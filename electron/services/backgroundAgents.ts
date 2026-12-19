import { app, Notification } from 'electron';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { askDeepThinker, searchLiveWeb } from './mediaAndSearch';
import { queryLocalLmStudio, searchDuckDuckGoFree } from './router';
import { SettingsStore } from './settingsStore';

export type BackgroundAgentKind = 'research' | 'watcher' | 'reminder';
export type BackgroundAgentStatus = 'running' | 'scheduled' | 'paused' | 'completed' | 'error';

export interface BackgroundAgentRecord {
  id: string;
  title: string;
  prompt: string;
  kind: BackgroundAgentKind;
  status: BackgroundAgentStatus;
  intervalMinutes?: number; // for 'watcher'
  delayMinutes?: number; // for 'reminder'
  useLocalQwen?: boolean;
  createdAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  runCount: number;
  lastSummary?: string;
  lastSources?: Array<{ title: string; url: string }>;
  lastError?: string;
}

/**
 * Persistent Background Agents, Research Workers & Scheduled Watchers for Mr. Handy.
 * Runs completely in parallel without blocking voice chat, persists across restarts,
 * and speaks / pops Windows notifications when tasks or watchers fire.
 */
export class BackgroundAgentManager extends EventEmitter {
  private filePath: string;
  private settingsStore: SettingsStore;
  private agents: BackgroundAgentRecord[] = [];
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(settingsStore: SettingsStore) {
    super();
    this.settingsStore = settingsStore;
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'mr-handy-agents.json');
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          this.agents = parsed.slice(-50);
        }
      }
    } catch {
      this.agents = [];
    }

    // Re-arm persisted scheduled watchers & pending reminders on startup
    const now = Date.now();
    for (const a of this.agents) {
      if (a.status === 'running') {
        a.status = a.kind === 'watcher' ? 'scheduled' : 'error';
        if (a.status === 'error') a.lastError = 'App restarted while running';
      }
      if (a.kind === 'watcher' && a.status === 'scheduled') {
        this.scheduleWatcher(a);
      } else if (a.kind === 'reminder' && a.status === 'scheduled' && a.nextRunAt) {
        const remainingMs = Math.max(2000, a.nextRunAt - now);
        this.scheduleReminderTimer(a, remainingMs);
      }
    }
    this.save();
  }

  private save(): void {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.agents.slice(-50), null, 2), 'utf8');
    } catch {
      // ignore
    }
  }

  private emitUpdated(): void {
    this.save();
    this.emit('updated', this.list());
  }

  list(): BackgroundAgentRecord[] {
    return [...this.agents].sort((a, b) => b.createdAt - a.createdAt);
  }

  create(input: {
    title: string;
    prompt: string;
    kind: BackgroundAgentKind;
    intervalMinutes?: number;
    delayMinutes?: number;
    useLocalQwen?: boolean;
  }): BackgroundAgentRecord {
    const now = Date.now();
    const id = `agent-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const kind: BackgroundAgentKind =
      input.kind === 'watcher' || input.kind === 'reminder' ? input.kind : 'research';

    const intervalMinutes =
      kind === 'watcher' ? Math.max(1, Math.min(1440, Number(input.intervalMinutes) || 30)) : undefined;
    const delayMinutes =
      kind === 'reminder' ? Math.max(0.1, Math.min(1440, Number(input.delayMinutes) || 5)) : undefined;

    const record: BackgroundAgentRecord = {
      id,
      title: String(input.title || input.prompt || 'Background Agent').trim().slice(0, 72),
      prompt: String(input.prompt || input.title || '').trim(),
      kind,
      status: kind === 'research' ? 'running' : 'scheduled',
      intervalMinutes,
      delayMinutes,
      useLocalQwen: Boolean(input.useLocalQwen),
      createdAt: now,
      runCount: 0,
      nextRunAt:
        kind === 'reminder'
          ? now + Math.round((delayMinutes || 5) * 60_000)
          : kind === 'watcher'
          ? now + Math.round((intervalMinutes || 30) * 60_000)
          : undefined,
    };

    this.agents.unshift(record);
    this.emitUpdated();

    if (kind === 'research') {
      void this.executeAgent(record.id);
    } else if (kind === 'watcher') {
      // Run an immediate baseline check + schedule recurring loop
      void this.executeAgent(record.id);
      this.scheduleWatcher(record);
    } else if (kind === 'reminder') {
      this.scheduleReminderTimer(record, Math.max(1000, Math.round((delayMinutes || 5) * 60_000)));
    }

    return record;
  }

  private clearTimer(id: string): void {
    const existing = this.timers.get(id);
    if (existing) {
      clearTimeout(existing);
      clearInterval(existing);
      this.timers.delete(id);
    }
  }

  private scheduleWatcher(record: BackgroundAgentRecord): void {
    this.clearTimer(record.id);
    const ms = Math.max(60_000, Math.round((record.intervalMinutes || 30) * 60_000));
    record.nextRunAt = Date.now() + ms;
    const handle = setInterval(() => {
      const current = this.agents.find((x) => x.id === record.id);
      if (!current || current.status === 'paused') return;
      current.nextRunAt = Date.now() + ms;
      void this.executeAgent(record.id);
    }, ms);
    this.timers.set(record.id, handle);
  }

  private scheduleReminderTimer(record: BackgroundAgentRecord, delayMs: number): void {
    this.clearTimer(record.id);
    record.nextRunAt = Date.now() + delayMs;
    const handle = setTimeout(() => {
      this.timers.delete(record.id);
      const current = this.agents.find((x) => x.id === record.id);
      if (!current || current.status === 'paused') return;
      current.status = 'completed';
      current.lastRunAt = Date.now();
      current.nextRunAt = undefined;
      current.runCount += 1;
      current.lastSummary = `Reminder: ${current.prompt}`;
      this.emitUpdated();
      this.notifyDesktop(`Mr. Handy Reminder: ${current.title}`, current.prompt);
      this.emit('completed', {
        agent: current,
        summary: `Pardon the interruption, sir—your reminder is up: ${current.prompt}`,
        sources: [],
      });
    }, delayMs);
    this.timers.set(record.id, handle);
  }

  async runNow(id: string): Promise<BackgroundAgentRecord | null> {
    const found = this.agents.find((a) => a.id === id);
    if (!found) return null;
    if (found.kind === 'reminder') {
      this.clearTimer(id);
      found.status = 'completed';
      found.lastRunAt = Date.now();
      found.nextRunAt = undefined;
      found.runCount += 1;
      found.lastSummary = `Reminder: ${found.prompt}`;
      this.emitUpdated();
      this.notifyDesktop(`Mr. Handy Reminder: ${found.title}`, found.prompt);
      this.emit('completed', {
        agent: found,
        summary: `Your reminder: ${found.prompt}`,
        sources: [],
      });
      return found;
    }
    await this.executeAgent(id);
    return this.agents.find((a) => a.id === id) || null;
  }

  togglePause(id: string): BackgroundAgentRecord | null {
    const found = this.agents.find((a) => a.id === id);
    if (!found) return null;
    if (found.status === 'paused') {
      if (found.kind === 'watcher') {
        found.status = 'scheduled';
        this.scheduleWatcher(found);
      } else if (found.kind === 'reminder') {
        found.status = 'scheduled';
        this.scheduleReminderTimer(found, Math.max(5000, Math.round((found.delayMinutes || 5) * 60_000)));
      } else {
        found.status = 'running';
        void this.executeAgent(found.id);
      }
    } else {
      this.clearTimer(id);
      found.status = 'paused';
      found.nextRunAt = undefined;
    }
    this.emitUpdated();
    return found;
  }

  remove(id: string): boolean {
    this.clearTimer(id);
    const before = this.agents.length;
    this.agents = this.agents.filter((a) => a.id !== id);
    if (this.agents.length !== before) {
      this.emitUpdated();
      return true;
    }
    return false;
  }

  private notifyDesktop(title: string, body: string): void {
    try {
      if (Notification.isSupported()) {
        new Notification({ title, body: body.slice(0, 220) }).show();
      }
    } catch {
      // ignore
    }
  }

  private async executeAgent(id: string): Promise<void> {
    const agent = this.agents.find((a) => a.id === id);
    if (!agent || agent.status === 'paused') return;

    agent.status = 'running';
    agent.lastError = undefined;
    this.emitUpdated();

    const settings = this.settingsStore.getRaw();
    const apiKey = this.settingsStore.getGeminiApiKey();

    try {
      let answer = '';
      let sources: Array<{ title: string; url: string }> = [];

      if (agent.useLocalQwen || settings.mode === 'offline-local' || !apiKey) {
        let localPrompt = agent.prompt;
        if (settings.localQwenWebSearch !== false) {
          try {
            const ddg = await searchDuckDuckGoFree(agent.prompt);
            if (ddg.contextText) {
              sources = ddg.sources;
              localPrompt = `${agent.prompt}\n\n[Live Web Search Snippets ($0 DuckDuckGo)]:\n${ddg.contextText}\n\nAnswer accurately using these fresh results.`;
            }
          } catch {
            // offline fallback cleanly
          }
        }
        const qwenRes = await queryLocalLmStudio({
          prompt: localPrompt,
          baseUrl: settings.lmStudioBaseUrl,
          model: settings.lmStudioModel,
        });
        answer = qwenRes.text;
        this.emit('metric', { type: 'qwen', amount: 1 });
      } else if (
        agent.kind === 'watcher' ||
        /\b(price|deal|sale|news|latest|today|weather|score|stock|release|update|check online|search)\b/i.test(
          agent.prompt
        )
      ) {
        const webRes = await searchLiveWeb({
          apiKey,
          query: agent.prompt,
        });
        answer = webRes.answer;
        sources = webRes.sources;
        this.emit('metric', { type: 'search', amount: 1 });
      } else {
        const deepRes = await askDeepThinker({
          apiKey,
          question: agent.prompt,
          model: settings.deepThinkerModel || 'gemini-4-neon',
          externalConfig: {
            provider: settings.externalProvider,
            baseUrl: settings.externalBaseUrl,
            apiKey: this.settingsStore.getExternalApiKey(),
            model: settings.externalModel,
          },
        });
        answer = deepRes.answer;
        this.emit('metric', { type: 'deep-think', amount: 1 });
      }

      agent.lastRunAt = Date.now();
      agent.runCount += 1;
      agent.lastSummary = answer;
      agent.lastSources = sources;
      agent.status = agent.kind === 'watcher' ? 'scheduled' : 'completed';
      if (agent.kind === 'watcher') {
        agent.nextRunAt = Date.now() + Math.max(60_000, Math.round((agent.intervalMinutes || 30) * 60_000));
      }
      this.emitUpdated();

      this.notifyDesktop(`Mr. Handy Agent: ${agent.title}`, answer);
      this.emit('completed', {
        agent,
        summary: answer,
        sources,
      });
    } catch (err) {
      agent.lastRunAt = Date.now();
      agent.lastError = String((err as Error)?.message || err);
      agent.status = agent.kind === 'watcher' ? 'scheduled' : 'error';
      this.emitUpdated();
    }
  }

  shutdown(): void {
    for (const id of this.timers.keys()) {
      this.clearTimer(id);
    }
  }
}
