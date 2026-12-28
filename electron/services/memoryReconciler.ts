import { EventEmitter } from 'node:events';
import { MemoryStore, ReconcileFactInput } from './memoryStore';
import { queryLocalLmStudio } from './router';
import { SettingsStore } from './settingsStore';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  ts: number;
}

/**
 * Mem0-style Silent Background Memory Extractor & Reconciler.
 * - Buffers recent conversation turns with ZERO voice-turn latency.
 * - After 25s of idle (with >=2 new turns), runs a lightweight extraction pass on
 *   $0 Local LM Studio Qwen4 (preferred when reachable) or Gemini 3.5 Flash-Lite.
 * - Outputs explicit ADD / UPDATE / DELETE / NOOP JSON ops reconciled via Graphiti-style
 *   temporal invalidation (`validAt` / `invalidAt` / `supersededBy`) in MemoryStore.
 */
export class BackgroundMemoryReconciler extends EventEmitter {
  private memoryStore: MemoryStore;
  private settingsStore: SettingsStore;
  private buffer: ChatTurn[] = [];
  private idleTimer: NodeJS.Timeout | null = null;
  private running = false;
  private idleDelayMs = 25_000;

  constructor(memoryStore: MemoryStore, settingsStore: SettingsStore) {
    super();
    this.memoryStore = memoryStore;
    this.settingsStore = settingsStore;
  }

  recordTurn(role: 'user' | 'assistant', text: string): void {
    const clean = String(text || '').trim();
    if (!clean || clean.length < 4) return;
    this.buffer.push({ role, text: clean.slice(0, 600), ts: Date.now() });
    if (this.buffer.length > 16) this.buffer = this.buffer.slice(-16);

    if (this.idleTimer) clearTimeout(this.idleTimer);
    if (this.buffer.filter((t) => t.role === 'user').length >= 1 && this.buffer.length >= 2) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null;
        void this.flushNow();
      }, this.idleDelayMs);
    }
  }

  stop(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  async flushNow(): Promise<{ processed: number; applied: number }> {
    if (this.running || this.buffer.length < 2) return { processed: 0, applied: 0 };
    const settings = this.settingsStore.getRaw();
    if (settings.memoryAutoInject === false) {
      this.buffer = [];
      return { processed: 0, applied: 0 };
    }

    const turns = this.buffer.splice(0, this.buffer.length);
    const hasSubstantiveUserTurn = turns.some((t) => t.role === 'user' && t.text.length >= 16);
    if (!hasSubstantiveUserTurn) return { processed: turns.length, applied: 0 };

    this.running = true;
    try {
      const existing = this.memoryStore
        .list(false)
        .slice(0, 25)
        .map((m) => `- [${m.category}] "${m.title}": ${m.details.slice(0, 140)}`)
        .join('\n');

      const transcript = turns.map((t) => `${t.role.toUpperCase()}: ${t.text}`).join('\n');
      const prompt = [
        'Extract ONLY durable, long-term user facts, preferences, hardware/software setups, or active projects from the conversation below.',
        'Ignore transient chatter, one-off weather checks, music play commands, or small talk (return {"ops":[]} if nothing durable was learned).',
        'Compare against EXISTING MEMORIES and emit JSON with operations: ADD, UPDATE (when an existing fact changed), DELETE (when user explicitly negated/stopped something), or NOOP.',
        'Return STRICT JSON ONLY: {"ops":[{"action":"ADD|UPDATE|DELETE|NOOP","title":"short title","category":"preference|project|note","details":"concise fact","targetTitleOrId":"exact existing title if UPDATE/DELETE","tier":"core|archival"}]}',
        '',
        'EXISTING MEMORIES:',
        existing || '(none)',
        '',
        'CONVERSATION:',
        transcript,
      ].join('\n');

      const rawJson = await this.callCheapExtractor(prompt);
      const ops = parseReconcileOpsJson(rawJson);
      let applied = 0;
      for (const op of ops.slice(0, 5)) {
        const res = this.memoryStore.reconcileFact({
          ...op,
          // Always route silently extracted background facts to user approval queue ("suggested")
          // so Mr. Handy never silently overwrites your confirmed profile behind your back!
          status: 'suggested',
        });
        if (res.applied) {
          applied++;
          this.emit('reconciled', { action: res.action, entry: res.entry });
        }
      }
      // Periodic sleep-time archival compaction
      this.memoryStore.compactArchivalHistory(60);
      return { processed: turns.length, applied };
    } catch {
      return { processed: turns.length, applied: 0 };
    } finally {
      this.running = false;
    }
  }

  private async callCheapExtractor(prompt: string): Promise<string> {
    const settings = this.settingsStore.getRaw();

    // 1. Try $0 Local LM Studio Qwen first if running locally
    if (settings.lmStudioBaseUrl) {
      try {
        const local = await queryLocalLmStudio({
          baseUrl: settings.lmStudioBaseUrl,
          model: settings.lmStudioFastModel || settings.lmStudioModel || 'qwen/qwen4-35b-a3b',
          prompt,
          systemPrompt: 'You are a silent background memory reconciler. Output strict JSON only.',
        });
        if (local.text && local.text.includes('{')) return local.text;
      } catch {
        // LM Studio offline -> fall through to ultra-cheap Gemini Flash-Lite
      }
    }

    // 2. Fallback to ultra-cheap Gemini 3.5 Flash-Lite
    const apiKey = this.settingsStore.getGeminiApiKey();
    if (!apiKey) return '{"ops":[]}';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
          maxOutputTokens: 450,
        },
      }),
    });
    if (!res.ok) return '{"ops":[]}';
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '{"ops":[]}';
  }
}

export function parseReconcileOpsJson(raw: string): ReconcileFactInput[] {
  const txt = String(raw || '').trim();
  const match = txt.match(/\{[\s\S]*\}/);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[0]) as { ops?: unknown[] };
    if (!Array.isArray(parsed.ops)) return [];
    const out: ReconcileFactInput[] = [];
    for (const item of parsed.ops) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const act = String(o.action || 'NOOP').toUpperCase();
      if (!['ADD', 'UPDATE', 'DELETE', 'NOOP'].includes(act)) continue;
      const title = String(o.title || '').trim();
      if (!title) continue;
      const catRaw = String(o.category || 'note').toLowerCase();
      const category = catRaw === 'preference' || catRaw === 'project' ? catRaw : 'note';
      const tier = String(o.tier || 'core').toLowerCase() === 'archival' ? 'archival' : 'core';
      out.push({
        action: act as 'ADD' | 'UPDATE' | 'DELETE' | 'NOOP',
        title: title.slice(0, 90),
        category,
        details: String(o.details || '').trim().slice(0, 600),
        targetTitleOrId: typeof o.targetTitleOrId === 'string' ? o.targetTitleOrId.trim() : undefined,
        tier,
      });
    }
    return out;
  } catch {
    return [];
  }
}
