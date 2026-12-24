import { app, Notification } from 'electron';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFileAsync } from './atomicStore';
import { askDeepThinker, searchLiveWeb } from './mediaAndSearch';
import { queryLocalLmStudio, searchDuckDuckGoFree, searchSlickdealsFree } from './router';
import { SettingsStore } from './settingsStore';

export type BackgroundAgentKind = 'research' | 'builder' | 'watcher' | 'reminder';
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
  modelOverride?: 'gemini-4-carbon' | 'gemini-4-neon';
  modelUsed?: string;
  artifactPath?: string;
  artifactHtml?: string;
  createdAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  remainingMs?: number; // saved when a reminder is paused
  runCount: number;
  lastSummary?: string;
  lastDigest?: string; // normalized hash of prior watcher output for diff-aware notifications
  lastSources?: Array<{ title: string; url: string }>;
  lastError?: string;
}

function digestWatcherContent(text: string, sources: Array<{ title: string; url: string }>): string {
  const normText = String(text || '')
    .toLowerCase()
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 600);
  const srcKey = sources
    .slice(0, 5)
    .map((s) => s.url)
    .sort()
    .join('|');
  return crypto.createHash('sha1').update(`${normText}::${srcKey}`).digest('hex').slice(0, 16);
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
  private inFlight = new Set<string>();
  private isShutDown = false;
  private localQueue: Promise<void> = Promise.resolve();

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
          this.agents = parsed.slice(0, 50);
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
        const remaining = a.nextRunAt ? Math.max(5000, a.nextRunAt - now) : undefined;
        this.scheduleWatcher(a, remaining);
      } else if (a.kind === 'reminder' && a.status === 'scheduled' && a.nextRunAt) {
        const remainingMs = Math.max(2000, a.nextRunAt - now);
        this.scheduleReminderTimer(a, remainingMs);
      }
    }
    this.save();
  }

  private save(): void {
    // Strip heavy artifactHtml from persisted JSON (kept cleanly on disk at artifactPath)
    const compact = this.agents.slice(0, 50).map(({ artifactHtml: _omit, ...rest }) => rest);
    void atomicWriteFileAsync(this.filePath, JSON.stringify(compact, null, 2));
  }

  private emitUpdated(): void {
    this.save();
    this.emit('updated', this.list());
  }

  list(): BackgroundAgentRecord[] {
    return this.agents
      .map(({ artifactHtml: _omit, ...rest }) => rest as BackgroundAgentRecord)
      .sort((a, b) => b.createdAt - a.createdAt);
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
      input.kind === 'builder' || input.kind === 'watcher' || input.kind === 'reminder'
        ? input.kind
        : 'research';

    const intervalMinutes =
      kind === 'watcher' ? Math.max(1, Math.min(1440, Number(input.intervalMinutes) || 30)) : undefined;
    const delayMinutes =
      kind === 'reminder' ? Math.max(0.1, Math.min(1440, Number(input.delayMinutes) || 5)) : undefined;

    const settings = this.settingsStore.getRaw();
    const assignedModel =
      kind === 'reminder'
        ? 'Local Timer'
        : input.useLocalQwen || settings.mode === 'offline-local'
          ? `Local ${settings.lmStudioModel || 'Qwen4'}`
          : kind === 'builder'
            ? settings.deepThinkerModel || 'gemini-4-carbon'
            : kind === 'watcher'
              ? 'gemini-4-neon (Web Search)'
              : settings.deepThinkerModel || 'gemini-4-neon';

    const record: BackgroundAgentRecord = {
      id,
      title: String(input.title || input.prompt || 'Background Agent').trim().slice(0, 72),
      modelUsed: assignedModel,
      prompt: String(input.prompt || input.title || '').trim(),
      kind,
      status: kind === 'research' || kind === 'builder' ? 'running' : 'scheduled',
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

    // Capacity guard: recycle ONLY finished history (completed/error) so active workers/reminders NEVER lose their timers!
    if (this.agents.length >= 50) {
      let idxToEvict = -1;
      for (let i = this.agents.length - 1; i >= 0; i--) {
        if (this.agents[i].status === 'completed' || this.agents[i].status === 'error') {
          idxToEvict = i;
          break;
        }
      }
      if (idxToEvict === -1) {
        throw new Error('Maximum of 50 active background workers reached. Pause or remove an active worker first.');
      }
      const [evicted] = this.agents.splice(idxToEvict, 1);
      if (evicted) this.clearTimer(evicted.id);
    }

    this.agents.unshift(record);
    this.emitUpdated();

    if (kind === 'research' || kind === 'builder') {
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

  private scheduleWatcher(record: BackgroundAgentRecord, customDelayMs?: number): void {
    this.clearTimer(record.id);
    if (this.isShutDown) return;
    const intervalMs = Math.max(60_000, Math.round((record.intervalMinutes || 30) * 60_000));
    const delayMs = customDelayMs !== undefined ? Math.max(5000, customDelayMs) : intervalMs;
    record.nextRunAt = Date.now() + delayMs;
    const handle = setTimeout(() => {
      this.timers.delete(record.id);
      if (this.isShutDown) return;
      const current = this.agents.find((x) => x.id === record.id);
      if (!current || current.status === 'paused') return;
      if (current.status === 'running' || this.inFlight.has(record.id)) {
        this.scheduleWatcher(current);
        return;
      }
      void this.executeAgent(record.id).finally(() => {
        if (this.isShutDown) return;
        const after = this.agents.find((x) => x.id === record.id);
        if (after && after.status !== 'paused') {
          this.scheduleWatcher(after);
          this.save();
        }
      });
    }, delayMs);
    this.timers.set(record.id, handle);
  }

  private scheduleReminderTimer(record: BackgroundAgentRecord, delayMs: number): void {
    this.clearTimer(record.id);
    if (this.isShutDown) return;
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
    const wasPausedWatcher = found.kind === 'watcher' && found.status === 'paused';
    if (found.status === 'paused') {
      found.status = found.kind === 'watcher' ? 'scheduled' : 'running';
    }
    await this.executeAgent(id, true);
    const after = this.agents.find((a) => a.id === id) || null;
    if (after && after.kind === 'watcher' && after.status !== 'paused' && (wasPausedWatcher || !this.timers.has(after.id))) {
      this.scheduleWatcher(after);
      this.save();
    }
    return after;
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
        const resumeMs =
          found.remainingMs && found.remainingMs > 1000
            ? found.remainingMs
            : Math.max(5000, Math.round((found.delayMinutes || 5) * 60_000));
        found.remainingMs = undefined;
        this.scheduleReminderTimer(found, resumeMs);
      } else {
        found.status = 'running';
        void this.executeAgent(found.id);
      }
    } else {
      if (found.kind === 'reminder' && found.nextRunAt) {
        found.remainingMs = Math.max(2000, found.nextRunAt - Date.now());
      }
      this.clearTimer(id);
      found.status = 'paused';
      found.nextRunAt = undefined;
    }
    this.emitUpdated();
    return found;
  }

  /**
   * Escalates a finished/weak worker (never reminders) to Gemini 4 Carbon (or External Smart) and re-runs it.
   */
  retrySmarter(id?: string, feedback?: string): BackgroundAgentRecord | null {
    const target = id
      ? this.agents.find((a) => a.id === id && a.kind !== 'reminder')
      : this.agents.find((a) => a.kind !== 'reminder' && (a.status === 'completed' || a.status === 'error'));
    if (!target || this.inFlight.has(target.id)) return null;

    target.useLocalQwen = false;
    target.modelOverride = 'gemini-4-carbon';
    if (feedback && feedback.trim()) {
      target.prompt = `${target.prompt}\n\n[User Refinement]: ${feedback.trim()}`;
    }
    target.status = 'running';
    target.lastError = undefined;
    this.emitUpdated();
    void this.executeAgent(target.id, true).finally(() => {
      if (this.isShutDown) return;
      const after = this.agents.find((a) => a.id === target.id);
      if (after && after.kind === 'watcher' && after.status !== 'paused' && !this.timers.has(after.id)) {
        this.scheduleWatcher(after);
        this.save();
      }
    });
    return target;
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

  private async runSerializedLocal<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.localQueue;
    let release!: () => void;
    this.localQueue = new Promise<void>((r) => {
      release = r;
    });
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async executeAgent(id: string, forceManual = false): Promise<void> {
    if (this.inFlight.has(id)) return;
    const agent = this.agents.find((a) => a.id === id);
    if (!agent || (!forceManual && agent.status === 'paused')) return;

    this.inFlight.add(id);
    agent.status = 'running';
    agent.lastError = undefined;
    this.emitUpdated();

    const settings = this.settingsStore.getRaw();
    const apiKey = this.settingsStore.getGeminiApiKey();
    const extKey = this.settingsStore.getExternalApiKey();
    const hasExt = Boolean(extKey && settings.externalProvider !== 'none');
    const forceSmarterCloud = Boolean(agent.modelOverride && (apiKey || hasExt));
    const preferExternal = hasExt && (settings.mode === 'external-api' || !apiKey);
    const useLocal = !forceSmarterCloud && (agent.useLocalQwen || settings.mode === 'offline-local' || (!apiKey && !hasExt));

    try {
      let answer = '';
      let modelUsed = agent.modelUsed || '';
      let sources: Array<{ title: string; url: string }> = [];
      let artifactPath: string | undefined;
      let artifactHtml: string | undefined;

      if (agent.kind === 'builder') {
        const buildPrompt = `You are Mr. Handy's autonomous Builder Subagent (running in the background while the Talker keeps conversing).\nTask: ${agent.prompt}\n\nOutput:\n1. A 1-2 sentence summary of what you built.\n2. If this is a visual widget, dashboard, calculator, game, or interactive app, provide ONE complete self-contained \`\`\`html ... \`\`\` block (dark modern theme, inline CSS & JS, zero external CDN links).\n3. If this is a script/utility, provide ONE complete fenced code block (\`\`\`python / \`\`\`js / \`\`\`powershell).`;

        if (useLocal) {
          const qwenRes = await this.runSerializedLocal(() =>
            queryLocalLmStudio({
              prompt: buildPrompt,
              baseUrl: settings.lmStudioBaseUrl,
              model: settings.lmStudioModel,
            })
          );
          answer = qwenRes.text;
          modelUsed = `Local ${qwenRes.model || settings.lmStudioModel || 'Qwen4'}`;
          this.emit('metric', { type: 'qwen', amount: 1 });
        } else {
          const deepRes = await askDeepThinker({
            apiKey,
            question: buildPrompt,
            model: preferExternal
              ? 'external'
              : agent.modelOverride || settings.deepThinkerModel || 'gemini-4-carbon',
            externalConfig: {
              provider: settings.externalProvider,
              baseUrl: settings.externalBaseUrl,
              apiKey: extKey,
              model: settings.externalModel,
            },
          });
          answer = deepRes.answer;
          modelUsed = deepRes.modelUsed;
          this.emit('metric', { type: 'deep-think', amount: 1 });
        }

        // Save built code/widget artifact cleanly to ~/Documents/MrHandy-Builds (supports languages like c++, html, ts)
        const fence = answer.match(/```([a-zA-Z0-9_+#.-]+)?\s*\n([\s\S]*)\n```/);
        if (fence && fence[2]) {
          const lang = (fence[1] || 'html').toLowerCase();
          const code = fence[2].trim();
          const extMap: Record<string, string> = {
            html: 'html',
            htm: 'html',
            js: 'js',
            javascript: 'js',
            ts: 'ts',
            python: 'py',
            py: 'py',
            powershell: 'ps1',
            ps1: 'ps1',
            json: 'json',
            css: 'css',
            'c++': 'cpp',
            cpp: 'cpp',
          };
          const ext = extMap[lang] || 'txt';
          const outDir = path.join(os.homedir(), 'Documents', 'MrHandy-Builds');
          fs.mkdirSync(outDir, { recursive: true });
          const slug =
            agent.title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '')
              .slice(0, 36) || 'widget';
          artifactPath = path.join(outDir, `${slug}-${Date.now()}.${ext}`);
          await fs.promises.writeFile(artifactPath, code, 'utf8');
          if (ext === 'html') {
            artifactHtml = code;
          }
          answer = `${answer.replace(/```[\s\S]*```/g, '').trim() || `Built ${agent.title}.`}\nSaved build artifact: ${artifactPath}`;
        }
      } else if (useLocal) {
        let localPrompt = agent.prompt;
        if (settings.localQwenWebSearch !== false) {
          try {
            const wantsDeals = /\b(deal|deals|discount|sale|clearance|slickdeals)\b/i.test(agent.prompt);
            const [ddg, sd] = await Promise.all([
              searchDuckDuckGoFree(agent.prompt),
              wantsDeals
                ? searchSlickdealsFree(agent.prompt)
                : Promise.resolve({ contextText: '', sources: [] }),
            ]);
            const extraBlocks: string[] = [];
            if (sd.contextText) {
              sources.push(...sd.sources);
              extraBlocks.push(`[Live Slickdeals Feed ($0)]:\n${sd.contextText}`);
            }
            if (ddg.contextText) {
              sources.push(...ddg.sources);
              extraBlocks.push(`[Live Web Search Snippets ($0 DuckDuckGo)]:\n${ddg.contextText}`);
            }
            if (extraBlocks.length) {
              localPrompt = `${agent.prompt}\n\n${extraBlocks.join('\n\n')}\n\nAnswer accurately using these fresh results.`;
            }
          } catch {
            // offline fallback cleanly
          }
        }
        const qwenRes = await this.runSerializedLocal(() =>
          queryLocalLmStudio({
            prompt: localPrompt,
            baseUrl: settings.lmStudioBaseUrl,
            model: settings.lmStudioModel,
          })
        );
        answer = qwenRes.text;
        modelUsed = `Local ${qwenRes.model || settings.lmStudioModel || 'Qwen4'}`;
        this.emit('metric', { type: 'qwen', amount: 1 });
      } else if (
        !preferExternal &&
        !agent.modelOverride &&
        (agent.kind === 'watcher' ||
          /\b(price|deal|sale|news|latest|today|weather|score|stock|release|update|check online|search)\b/i.test(
            agent.prompt
          ))
      ) {
        const webRes = await searchLiveWeb({
          apiKey,
          query: agent.prompt,
        });
        answer = webRes.answer;
        sources = webRes.sources;
        modelUsed = `${webRes.modelUsed} (Web Search)`;
        this.emit('metric', { type: 'search', amount: 1 });
      } else {
        let q = agent.prompt;
        if (
          agent.kind === 'watcher' ||
          /\b(price|deal|sale|news|latest|today|weather|score|slickdeals|release|search)\b/i.test(agent.prompt)
        ) {
          try {
            const wantsDeals = /\b(deal|deals|discount|sale|clearance|slickdeals)\b/i.test(agent.prompt);
            const [ddg, sd] = await Promise.all([
              searchDuckDuckGoFree(agent.prompt),
              wantsDeals ? searchSlickdealsFree(agent.prompt) : Promise.resolve({ contextText: '', sources: [] }),
            ]);
            sources.push(...sd.sources, ...ddg.sources);
            const ctx = [sd.contextText, ddg.contextText].filter(Boolean).join('\n\n');
            if (ctx) q = `${agent.prompt}\n\n[Live Web & Slickdeals ($0)]:\n${ctx}`;
          } catch {
            // continue without web context
          }
        }
        const deepRes = await askDeepThinker({
          apiKey,
          question: q,
          model: preferExternal
            ? 'external'
            : agent.modelOverride || settings.deepThinkerModel || 'gemini-4-neon',
          externalConfig: {
            provider: settings.externalProvider,
            baseUrl: settings.externalBaseUrl,
            apiKey: extKey,
            model: settings.externalModel,
          },
        });
        answer = deepRes.answer;
        modelUsed = deepRes.modelUsed;
        this.emit('metric', { type: 'deep-think', amount: 1 });
      }

      const liveAgent = this.agents.find((a) => a.id === id);
      if (!liveAgent || liveAgent.status === 'paused') {
        return;
      }

      const prevDigest = liveAgent.lastDigest;
      const nextDigest = liveAgent.kind === 'watcher' ? digestWatcherContent(answer, sources) : undefined;
      const watcherUnchanged =
        liveAgent.kind === 'watcher' &&
        !forceManual &&
        liveAgent.runCount > 0 &&
        Boolean(prevDigest && nextDigest && prevDigest === nextDigest);

      liveAgent.lastRunAt = Date.now();
      liveAgent.runCount += 1;
      liveAgent.lastSummary = watcherUnchanged
        ? `${answer}\n\n_(No new changes since last check)_`
        : answer;
      liveAgent.lastDigest = nextDigest;
      liveAgent.lastSources = sources;
      if (modelUsed) liveAgent.modelUsed = modelUsed;
      if (artifactPath) liveAgent.artifactPath = artifactPath;
      liveAgent.status = liveAgent.kind === 'watcher' ? 'scheduled' : 'completed';
      this.emitUpdated();

      // Diff-aware Watcher: stay quiet when nothing materially changed since the prior check!
      if (!watcherUnchanged) {
        this.notifyDesktop(`Mr. Handy Agent: ${liveAgent.title}`, answer);
        this.emit('completed', {
          agent: { ...liveAgent, artifactHtml },
          summary: answer,
          sources,
        });
      }
    } catch (err) {
      const liveAgent = this.agents.find((a) => a.id === id);
      if (!liveAgent || liveAgent.status === 'paused') {
        return;
      }
      liveAgent.lastRunAt = Date.now();
      liveAgent.lastError = String((err as Error)?.message || err);
      liveAgent.status = liveAgent.kind === 'watcher' ? 'scheduled' : 'error';
      this.emitUpdated();
    } finally {
      this.inFlight.delete(id);
    }
  }

  shutdown(): void {
    this.isShutDown = true;
    for (const id of this.timers.keys()) {
      this.clearTimer(id);
    }
  }
}
