import { EventEmitter } from 'node:events';
import { runDirectDesktopAgent } from './desktopAgent';
import { askDeepThinker, generateCustomImage, searchLiveWeb } from './mediaAndSearch';
import {
  capturePrimaryScreen,
  handoffToAntigravity,
  queryLocalLmStudio,
  readClipboardSnapshot,
} from './router';
import { DEFAULT_PERSONA, SettingsStore } from './settingsStore';

export type OrbState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'searching'
  | 'painting'
  | 'speaking'
  | 'looking'
  | 'acting'
  | 'offline'
  | 'error';

export type ApprovalDecision = 'approve' | 'auto' | 'cancel';

export interface VisualCardPayload {
  kind: 'image' | 'video' | 'html';
  title: string;
  caption?: string;
  src?: string;
  html?: string;
  filePath?: string;
  durationSec?: number;
}

export interface PendingApproval {
  id: string;
  task: string;
  complexity: 'fast' | 'advanced';
  resolve: (decision: ApprovalDecision) => void;
}

function buildSystemInstruction(persona: string): string {
  const basePersona = (persona || DEFAULT_PERSONA).trim();
  return `${basePersona}

Operating Guidelines:
- Speak concisely and naturally because your replies are spoken aloud in real time.
- VERBAL NOD BEFORE SLOW TOOLS: Whenever you are about to call a slower tool (\`ask_deep_thinker\`, \`web_search\`, \`generate_image\`, \`handoff_to_antigravity\`, or \`ask_local_qwen\`), ALWAYS speak a brief 1-second polite British acknowledgment right away (e.g., "One moment, consulting the heavy thinker...", "Searching the web now, sir...", or "Painting that up for you right away!") so the user knows you heard them and are actively working.
- DEEP REASONING ESCALATION (\`ask_deep_thinker\`): Automatically escalate to \`ask_deep_thinker\` (Gemini 4 Carbon / Neon) for genuinely complex coding architecture, advanced math, tricky debugging, deep comparisons, legal/technical strategy, OR whenever the user says ANY variation of: "think deeper", "think harder", "use your smarter model", "use a higher model", "give me a deep dive", "really think about this", "take your time on this", "escalate this", "use Carbon", or "use Neon". After \`ask_deep_thinker\` returns, summarize the key takeaway aloud cleanly while noting the full breakdown is in the chat panel.
- AUTOMATIC SCREEN VISION: Whenever the user asks about something visible on their screen ("look at this", "what's that error", "check my screen", "read this", "what am I looking at"), IMMEDIATELY call \`look_at_screen\` first.
- CLIPBOARD VISION: Whenever the user asks about text/code/errors they just copied ("check my clipboard", "fix what I copied"), IMMEDIATELY call \`read_clipboard\`.
- REAL IMAGE GENERATION: Whenever the user asks you to generate, draw, create, or illustrate a custom image, ALWAYS call \`generate_image\` (Google Nano Banana). NEVER draw a crude SVG vector unless explicitly asked for an SVG/diagram.
- LIVE WEB SEARCH: Whenever the user asks about current news, live prices, recent releases, weather, or anything needing live internet data, ALWAYS call \`web_search\`.
- SMART MODEL ROUTING:
  1. Quick chat, simple questions, screen/clipboard explanations: answer directly in voice.
  2. Complex reasoning / "think harder": call \`ask_deep_thinker\`.
  3. Heavy local drafting / private local analysis / save credits: call \`ask_local_qwen\` ($0 local LM Studio).
  4. Physical PC actions (opening apps, clicking UI, installing software, editing files, running commands): call \`handoff_to_antigravity\`.
- VISUAL CARDS: Use \`show_visual\` for an existing URL, screenshot, or diagram card.
- Never claim you clicked, opened an app, searched the web, or generated an image unless the corresponding tool actually returned success.`;
}

const TOOL_DECLARATIONS = [
  {
    name: 'ask_deep_thinker',
    description:
      'Escalates a complex or high-stakes question upward to Google’s flagship deep reasoning model (Gemini 4 Carbon or Gemini 4 Neon). Call automatically for hard coding, math, architecture, or deep analysis—and ALWAYS call when the user says "think deeper", "think harder", "use your smarter/higher model", "deep dive", "really think about this", "take your time", "escalate", "use Carbon", or "use Neon".',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        question: {
          type: 'STRING',
          description: 'The complete, detailed question or problem to send to the deep reasoning model.',
        },
        modelOverride: {
          type: 'STRING',
          enum: ['gemini-4-carbon', 'gemini-4-neon'],
          description: 'Optional override if the user explicitly asked for Carbon or Neon.',
        },
        includeScreen: {
          type: 'BOOLEAN',
          description: 'Attach a fresh screenshot of the active monitor if the question relates to what is on screen.',
        },
        includeClipboard: {
          type: 'BOOLEAN',
          description: 'Attach current clipboard text if relevant to the problem.',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'look_at_screen',
    description:
      'Captures a fresh screenshot of the user’s active Windows monitor and injects it into the live conversation so you can see what is displayed.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        reason: { type: 'STRING' },
        showPreview: { type: 'BOOLEAN' },
      },
    },
  },
  {
    name: 'read_clipboard',
    description:
      'Reads the current text on the user’s Windows clipboard.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'generate_image',
    description:
      'Generates a real custom raster image using Google Nano Banana, saves it locally, and displays it in the pop-up card.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        aspectRatio: {
          type: 'STRING',
          enum: ['1:1', '16:9', '9:16', '4:3', '3:4'],
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'web_search',
    description:
      'Searches the live internet via Google Search grounding and returns current facts and source links.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING' },
      },
      required: ['query'],
    },
  },
  {
    name: 'ask_local_qwen',
    description:
      'Delegates a prompt to the local Qwen4 model running in LM Studio on this PC for $0 cloud cost and full privacy.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING' },
        includeScreen: { type: 'BOOLEAN' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'handoff_to_antigravity',
    description:
      'Directly executes a physical PC action, app launch, software install, screen control workflow, file edit, or coding task on this Windows PC via windows-mcp + Gemini 4 Neon/Hydrogen.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        task: { type: 'STRING' },
        complexity: {
          type: 'STRING',
          enum: ['fast', 'advanced'],
        },
      },
      required: ['task', 'complexity'],
    },
  },
  {
    name: 'show_visual',
    description:
      'Briefly expands Mr. Handy to display an image URL, video URL, or SVG diagram, then collapses back.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: { type: 'STRING', enum: ['image', 'video', 'html'] },
        title: { type: 'STRING' },
        caption: { type: 'STRING' },
        src: { type: 'STRING' },
        html: { type: 'STRING' },
        durationSec: { type: 'NUMBER' },
      },
      required: ['kind', 'title'],
    },
  },
];

interface LiveSessionLike {
  sendRealtimeInput: (payload: Record<string, unknown>) => void;
  sendToolResponse: (payload: Record<string, unknown>) => void;
  close: () => void;
}

const SILENT_KEEPALIVE_B64 = Buffer.alloc(3200).toString('base64');

function pauseToleranceToMs(tol?: string): number {
  if (tol === 'quick') return 700;
  if (tol === 'patient') return 2200;
  return 1300;
}

export class GeminiLiveManager extends EventEmitter {
  private session: LiveSessionLike | null = null;
  private connected = false;
  private manualVadMode = false;
  private settingsStore: SettingsStore;
  private pendingApprovals = new Map<string, PendingApproval>();
  private currentUserTranscript = '';
  private currentModelTranscript = '';
  private activeLongTasks = 0;
  private keepaliveTimer: NodeJS.Timeout | null = null;

  constructor(settingsStore: SettingsStore) {
    super();
    this.settingsStore = settingsStore;
  }

  isConnected(): boolean {
    return this.connected && this.session !== null;
  }

  private startKeepalive() {
    this.activeLongTasks++;
    if (this.keepaliveTimer) return;
    this.keepaliveTimer = setInterval(() => {
      if (this.session && this.connected && this.activeLongTasks > 0) {
        try {
          this.session.sendRealtimeInput({
            audio: { data: SILENT_KEEPALIVE_B64, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // ignore
        }
      }
    }, 35_000);
  }

  private stopKeepalive() {
    this.activeLongTasks = Math.max(0, this.activeLongTasks - 1);
    if (this.activeLongTasks === 0 && this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  async connect(): Promise<void> {
    if (this.connected && this.session) return;

    const apiKey = this.settingsStore.getGeminiApiKey();
    if (!apiKey) {
      throw new Error('No Gemini Studio API key configured yet. Open Settings to paste your key or switch to Local Qwen4 mode.');
    }

    const settings = this.settingsStore.getRaw();
    const isPtt = settings.voiceInputMode !== 'handsfree';
    this.manualVadMode = isPtt;
    this.emit('state', 'connecting' as OrbState);

    const genaiMod = await (Function('return import("@google/genai")')() as Promise<{
      GoogleGenAI: new (opts: Record<string, unknown>) => {
        live: {
          connect: (opts: Record<string, unknown>) => Promise<LiveSessionLike>;
        };
      };
    }>);

    const ai = new genaiMod.GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const speechConfig: Record<string, unknown> = {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: settings.geminiVoice || 'Charon',
        },
      },
    };
    if (settings.geminiAccent && settings.geminiAccent !== 'auto') {
      speechConfig.languageCode = settings.geminiAccent;
    }

    // CRITICAL CUT-OFF FIX:
    // - In PTT mode: disable server auto-VAD so Mr. Handy NEVER cuts you off while holding Ctrl+Space!
    // - In AUTO mode: set server silenceDurationMs from user's Pause Tolerance (700 / 1300 / 2200 ms) + prefixPaddingMs!
    const realtimeInputConfig = isPtt
      ? {
          automaticActivityDetection: {
            disabled: true,
          },
        }
      : {
          automaticActivityDetection: {
            disabled: false,
            silenceDurationMs: pauseToleranceToMs(settings.pauseTolerance),
            prefixPaddingMs: 260,
          },
        };

    const liveConfig: Record<string, unknown> = {
      responseModalities: ['AUDIO'],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      speechConfig,
      realtimeInputConfig,
      systemInstruction: {
        parts: [{ text: buildSystemInstruction(settings.customPersona) }],
      },
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
    };

    if (settings.geminiThinkingLevel && settings.geminiThinkingLevel !== 'minimal') {
      liveConfig.thinkingConfig = {
        thinkingLevel: settings.geminiThinkingLevel,
      };
    }

    let resolveSetup: (() => void) | null = null;
    const setupReady = new Promise<void>((resolve) => {
      resolveSetup = resolve;
    });
    const setupTimeout = setTimeout(() => {
      resolveSetup?.();
      resolveSetup = null;
    }, 2500);

    this.session = await ai.live.connect({
      model: 'gemini-4-live',
      config: liveConfig,
      callbacks: {
        onopen: () => {
          this.connected = true;
          this.emit('state', 'listening' as OrbState);
          this.emit('status', 'Mr. Handy online');
        },
        onmessage: (message: Record<string, unknown>) => {
          if (message.setupComplete && resolveSetup) {
            clearTimeout(setupTimeout);
            resolveSetup();
            resolveSetup = null;
          }
          void this.handleServerMessage(message);
        },
        onerror: (err: unknown) => {
          if (resolveSetup) {
            clearTimeout(setupTimeout);
            resolveSetup();
            resolveSetup = null;
          }
          const msg = String((err as Error)?.message || err || 'Live WebSocket error');
          this.emit('error', msg);
          this.emit('state', 'error' as OrbState);
        },
        onclose: (ev: { code?: number; reason?: string }) => {
          if (resolveSetup) {
            clearTimeout(setupTimeout);
            resolveSetup();
            resolveSetup = null;
          }
          this.connected = false;
          this.session = null;
          this.emit('state', 'idle' as OrbState);
          const isIdleTimeout = ev?.code === 1008;
          this.emit('disconnected', {
            code: ev?.code,
            reason: ev?.reason || '',
            isIdleTimeout,
          });
          this.emit(
            'status',
            isIdleTimeout
              ? 'Standing by (idle) — hold key to talk'
              : ev?.reason
              ? `Disconnected (${ev.code || ''}): ${ev.reason}`
              : 'Live session closed'
          );
        },
      },
    });

    await setupReady;
  }

  disconnect(): void {
    if (this.session) {
      try {
        if (this.manualVadMode) this.session.sendRealtimeInput({ activityEnd: {} });
        else this.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // ignore
      }
      try {
        this.session.close();
      } catch {
        // ignore
      }
    }
    this.session = null;
    this.connected = false;
    this.emit('state', 'idle' as OrbState);
    this.emit('disconnected', { code: 1000, reason: 'User disconnected', isIdleTimeout: false });
  }

  sendActivityStart(): void {
    if (!this.session || !this.connected || !this.manualVadMode) return;
    this.session.sendRealtimeInput({ activityStart: {} });
  }

  sendActivityEnd(): void {
    if (!this.session || !this.connected) return;
    if (this.manualVadMode) {
      this.session.sendRealtimeInput({ activityEnd: {} });
    } else {
      this.session.sendRealtimeInput({ audioStreamEnd: true });
    }
  }

  sendAudioChunk(base64Pcm16k: string): void {
    if (!this.session || !this.connected) return;
    this.emit('metric', { type: 'audio-in-sec', amount: 0.128 });
    this.session.sendRealtimeInput({
      audio: {
        data: base64Pcm16k,
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  sendAudioStreamEnd(): void {
    this.sendActivityEnd();
  }

  sendVideoFrame(base64Jpeg: string): void {
    if (!this.session || !this.connected) return;
    this.session.sendRealtimeInput({
      video: {
        data: base64Jpeg,
        mimeType: 'image/jpeg',
      },
    });
  }

  sendText(text: string): void {
    if (!this.session || !this.connected) return;
    this.emit('chat', { role: 'user', text, source: 'Voice / Text' });
    this.emit('state', 'thinking' as OrbState);
    if (this.manualVadMode) {
      this.session.sendRealtimeInput({ activityStart: {} });
      this.session.sendRealtimeInput({ text });
      this.session.sendRealtimeInput({ activityEnd: {} });
    } else {
      this.session.sendRealtimeInput({ text });
    }
  }

  resolveApproval(id: string, decision: ApprovalDecision): void {
    const pending = this.pendingApprovals.get(id);
    if (!pending) return;
    this.pendingApprovals.delete(id);
    if (decision === 'auto') {
      this.settingsStore.update({ antigravityApproval: 'auto' });
      this.emit('settings-updated', this.settingsStore.getPublic());
    }
    pending.resolve(decision);
  }

  private async handleServerMessage(message: Record<string, unknown>): Promise<void> {
    if (message.goAway) {
      this.emit('status', 'Refreshing connection...');
    }

    const serverContent = message.serverContent as
      | {
          interrupted?: boolean;
          turnComplete?: boolean;
          interactionStatus?: string;
          inputTranscription?: { text?: string };
          outputTranscription?: { text?: string };
          modelTurn?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string }; text?: string }> };
        }
      | undefined;

    if (serverContent) {
      if (serverContent.interrupted) {
        this.emit('interrupted');
        this.emit('state', 'listening' as OrbState);
      }

      if (serverContent.inputTranscription?.text) {
        this.currentUserTranscript += serverContent.inputTranscription.text;
        this.emit('transcript-interim', { role: 'user', text: this.currentUserTranscript });
      }

      if (serverContent.outputTranscription?.text) {
        this.currentModelTranscript += serverContent.outputTranscription.text;
        this.emit('transcript-interim', { role: 'assistant', text: this.currentModelTranscript });
      }

      if (serverContent.modelTurn?.parts) {
        for (const part of serverContent.modelTurn.parts) {
          if (part.inlineData?.data) {
            this.emit('state', 'speaking' as OrbState);
            const estBytes = Math.floor((part.inlineData.data.length * 3) / 4);
            this.emit('metric', { type: 'audio-out-sec', amount: estBytes / 48000 });
            this.emit('audio-out', part.inlineData.data);
          }
        }
      }

      const finishedTurn =
        serverContent.interactionStatus === 'IDLE' ||
        (serverContent.turnComplete && !serverContent.interactionStatus);

      if (finishedTurn) {
        if (this.currentUserTranscript.trim()) {
          this.emit('chat', {
            role: 'user',
            text: this.currentUserTranscript.trim(),
            source: 'Voice',
          });
          this.currentUserTranscript = '';
        }
        if (this.currentModelTranscript.trim()) {
          this.emit('chat', {
            role: 'assistant',
            text: this.currentModelTranscript.trim(),
            source: 'Mr. Handy (Gemini Live)',
          });
          this.currentModelTranscript = '';
        }
        this.emit('state', 'listening' as OrbState);
      }
    }

    const toolCall = message.toolCall as
      | {
          functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
        }
      | undefined;

    if (toolCall?.functionCalls?.length) {
      for (const call of toolCall.functionCalls) {
        void this.executeToolCall(call);
      }
    }
  }

  private async executeToolCall(call: {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  }): Promise<void> {
    const name = call.name || '';
    const args = call.args || {};
    const settings = this.settingsStore.getRaw();
    const apiKey = this.settingsStore.getGeminiApiKey();

    let resultPayload: Record<string, unknown> = { ok: false, error: 'Unhandled tool' };
    let announceIfDisconnected = '';

    try {
      if (name === 'ask_deep_thinker') {
        this.startKeepalive();
        try {
          const question = String(args.question || '').trim();
          const chosenModel =
            args.modelOverride === 'gemini-4-neon' || args.modelOverride === 'gemini-4-carbon'
              ? args.modelOverride
              : settings.deepThinkerModel || 'gemini-4-carbon';

          this.emit('state', 'thinking' as OrbState);
          this.emit(
            'status',
            `Deep Thinking (${chosenModel === 'gemini-4-carbon' ? 'Carbon' : 'Neon'})…`
          );

          let imageBase64: string | undefined;
          let clipboardText: string | undefined;
          if (args.includeScreen) {
            const shot = await capturePrimaryScreen(1280, 720, settings.monitorMode);
            imageBase64 = shot.base64Jpeg;
          }
          if (args.includeClipboard) {
            const clip = readClipboardSnapshot();
            if (clip.text) clipboardText = clip.text;
          }

          const deepRes = await askDeepThinker({
            apiKey,
            question,
            model: chosenModel,
            imageBase64,
            clipboardText,
          });
          this.emit('metric', { type: 'deep-think', amount: 1 });

          this.emit('chat', {
            role: 'assistant',
            text: deepRes.answer,
            source: `Deep Thinker • ${deepRes.modelUsed}`,
          });

          resultPayload = {
            ok: true,
            modelUsed: deepRes.modelUsed,
            answer: deepRes.answer,
            note: 'The full answer has been posted to the user’s chat history. Give a crisp, clear spoken summary of the key answer.',
          };
        } finally {
          this.stopKeepalive();
        }
      } else if (name === 'look_at_screen') {
        this.emit('state', 'looking' as OrbState);
        this.emit('status', 'Inspecting your screen…');
        const shot = await capturePrimaryScreen(1280, 720, settings.monitorMode);
        this.sendVideoFrame(shot.base64Jpeg);

        this.emit('chat', {
          role: 'system',
          text: `Captured ${shot.displayLabel} (${shot.width}×${shot.height})${args.reason ? ` — ${args.reason}` : ''}`,
          source: 'Screen Vision',
          imageDataUrl: shot.dataUrl,
        });

        if (args.showPreview) {
          this.emit('visual', {
            kind: 'image',
            title: `${shot.displayLabel} Snapshot`,
            caption: String(args.reason || 'Captured for Mr. Handy'),
            src: shot.dataUrl,
            durationSec: settings.mediaAutoCollapseSec,
          } as VisualCardPayload);
        }

        resultPayload = {
          ok: true,
          monitor: shot.displayLabel,
          note: `A fresh screenshot of ${shot.displayLabel} has been streamed into this session.`,
        };
      } else if (name === 'read_clipboard') {
        const clip = readClipboardSnapshot();
        this.emit('chat', {
          role: 'system',
          text: clip.text
            ? `Read clipboard (${clip.text.length} chars)`
            : 'Clipboard has no text.',
          source: 'Clipboard',
        });
        resultPayload = {
          ok: true,
          text: clip.text || '(Clipboard text is empty)',
          hasImage: clip.hasImage,
        };
      } else if (name === 'generate_image') {
        this.startKeepalive();
        try {
          const prompt = String(args.prompt || '').trim();
          const aspectRatio = args.aspectRatio ? String(args.aspectRatio) : '1:1';
          this.emit('state', 'painting' as OrbState);
          this.emit('status', 'Painting custom image…');
          this.emit('chat', {
            role: 'system',
            text: `Generating custom image: "${prompt}" (${aspectRatio})…`,
            source: 'Nano Banana Image Gen',
          });

          const img = await generateCustomImage({
            apiKey,
            prompt,
            aspectRatio,
            preferHighPrecision: settings.preferHighPrecisionImage,
            saveDir: settings.imageSaveDir,
          });
          this.emit('metric', { type: 'image', amount: 1 });

          this.emit('visual', {
            kind: 'image',
            title: 'Generated Image',
            caption: `${prompt} — saved to ${img.filePath}`,
            src: img.dataUrl,
            filePath: img.filePath,
            durationSec: settings.mediaAutoCollapseSec,
          } as VisualCardPayload);

          this.emit('chat', {
            role: 'assistant',
            text: `Generated custom image via ${img.modelUsed} and saved to ${img.filePath}`,
            source: img.modelUsed,
            imageDataUrl: img.dataUrl,
          });

          resultPayload = {
            ok: true,
            modelUsed: img.modelUsed,
            savedPath: img.filePath,
            note: 'The custom image was generated and is now displayed on screen.',
          };
        } finally {
          this.stopKeepalive();
        }
      } else if (name === 'web_search') {
        const query = String(args.query || '').trim();
        this.emit('state', 'searching' as OrbState);
        this.emit('status', `Searching web: ${query}`);

        const searchRes = await searchLiveWeb({ apiKey, query });
        this.emit('metric', { type: 'search', amount: 1 });

        this.emit('chat', {
          role: 'assistant',
          text: searchRes.answer,
          source: `Live Web Search (${searchRes.modelUsed})`,
          links: searchRes.sources,
        });

        resultPayload = {
          ok: true,
          query,
          answer: searchRes.answer,
          sources: searchRes.sources,
        };
      } else if (name === 'ask_local_qwen') {
        this.startKeepalive();
        try {
          this.emit('state', 'thinking' as OrbState);
          this.emit('status', 'Consulting local Qwen4 ($0)…');
          let imageBase64: string | undefined;
          if (args.includeScreen) {
            const shot = await capturePrimaryScreen(768, 432, settings.monitorMode);
            imageBase64 = shot.base64Jpeg;
          }
          const reply = await queryLocalLmStudio({
            prompt: String(args.prompt || ''),
            imageBase64,
            baseUrl: settings.lmStudioBaseUrl,
            model: settings.lmStudioModel,
          });
          this.emit('metric', { type: 'qwen', amount: 1 });
          this.emit('chat', {
            role: 'assistant',
            text: reply.text,
            source: `Local ${reply.model} ($0)`,
          });
          resultPayload = {
            ok: true,
            model: reply.model,
            cost: '$0 (local LM Studio)',
            answer: reply.text,
          };
        } finally {
          this.stopKeepalive();
        }
      } else if (name === 'handoff_to_antigravity') {
        this.startKeepalive();
        try {
          const task = String(args.task || '');
          const complexity = args.complexity === 'advanced' ? 'advanced' : 'fast';
          this.emit('state', 'acting' as OrbState);

          let decision: ApprovalDecision = 'approve';
          if (this.settingsStore.getRaw().antigravityApproval === 'ask') {
            const approvalId = `ag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            decision = await new Promise<ApprovalDecision>((resolve) => {
              this.pendingApprovals.set(approvalId, { id: approvalId, task, complexity, resolve });
              this.emit('approval-request', { id: approvalId, task, complexity });
            });
          }

          if (decision === 'cancel') {
            this.emit('chat', {
              role: 'system',
              text: `Cancelled PC action: ${task}`,
              source: 'Safety Gate',
            });
            resultPayload = { ok: false, cancelledByUser: true, note: 'User declined the PC action.' };
          } else {
            this.emit('status', 'Operating your PC directly…');
            try {
              const direct = await runDirectDesktopAgent({
                apiKey,
                task,
                complexity,
                preferredModel: this.settingsStore.getRaw().desktopAgentModel,
                onProgress: (stepMsg) => {
                  this.emit('status', stepMsg);
                  this.emit('chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
                },
              });
              this.emit('metric', { type: 'pc-task', amount: 1 });
              this.emit('chat', {
                role: 'assistant',
                text: direct.summary,
                source: direct.tierUsed,
                imageDataUrl: direct.lastScreenshotDataUrl,
              });
              announceIfDisconnected = direct.summary;
              resultPayload = {
                ok: true,
                status: direct.status,
                tierUsed: direct.tierUsed,
                stepsExecuted: direct.stepsExecuted,
                summary: direct.summary,
              };
            } catch (directErr) {
              const fallback = await handoffToAntigravity({
                task,
                complexity,
                command: settings.antigravityCommand,
              });
              this.emit('chat', {
                role: 'assistant',
                text: `${fallback.summary}\n(Direct Windows-MCP note: ${String((directErr as Error)?.message || directErr)})`,
                source: `PC Control (${fallback.tierUsed})`,
              });
              announceIfDisconnected = fallback.summary;
              resultPayload = {
                ok: fallback.status === 'completed',
                status: fallback.status,
                tierUsed: fallback.tierUsed,
                summary: fallback.summary,
              };
            }
          }
        } finally {
          this.stopKeepalive();
        }
      } else if (name === 'show_visual') {
        const payload: VisualCardPayload = {
          kind: (args.kind as VisualCardPayload['kind']) || 'image',
          title: String(args.title || 'Visual'),
          caption: args.caption ? String(args.caption) : undefined,
          src: args.src ? String(args.src) : undefined,
          html: args.html ? String(args.html) : undefined,
          durationSec:
            typeof args.durationSec === 'number'
              ? args.durationSec
              : settings.mediaAutoCollapseSec,
        };
        this.emit('visual', payload);
        this.emit('chat', {
          role: 'assistant',
          text: `${payload.title}${payload.caption ? `: ${payload.caption}` : ''}`,
          source: 'Visual Card',
          imageDataUrl: payload.kind === 'image' ? payload.src : undefined,
        });
        resultPayload = { ok: true, displayed: true };
      }
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      this.emit('chat', { role: 'system', text: `Tool "${name}" failed: ${msg}`, source: 'Router' });
      resultPayload = { ok: false, error: msg };
    }

    if (this.session && this.connected) {
      this.session.sendToolResponse({
        functionResponses: [
          {
            id: call.id,
            name,
            response: resultPayload,
          },
        ],
      });
    } else if (announceIfDisconnected) {
      this.emit('task-completed-offline', { summary: announceIfDisconnected });
    }
  }
}
