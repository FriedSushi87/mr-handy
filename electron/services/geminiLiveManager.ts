import { EventEmitter } from 'node:events';
import { BackgroundAgentManager } from './backgroundAgents';
import {
  abortDesktopAgent,
  isDesktopAgentRunning,
  runDirectDesktopAgent,
  runExternalDesktopAgent,
  steerDesktopAgent,
} from './desktopAgent';
import { askDeepThinker, generateCustomImage, searchLiveWeb } from './mediaAndSearch';
import { McpHubManager } from './mcpHub';
import { intentClassifier } from './intentClassifier';
import { MemoryCategory, MemoryStore } from './memoryStore';
import { ScreenOverlayManager } from './overlayManager';
import { QuickActionKind, runQuickSystemAction, tryInstantFastPath } from './quickActions';
import { WarRoomCardKind, WarRoomManager } from './warRoomManager';
import {
  capturePrimaryScreen,
  handoffToAntigravity,
  queryLocalLmStudio,
  readClipboardSnapshot,
  selectLocalModelForPrompt,
} from './router';
import { locateScreenAnnotations } from './screenAnnotator';
import { DEFAULT_PERSONA, SettingsStore } from './settingsStore';
import { formatDurationHuman, TimerManager } from './timerManager';
import {
  escapeForSendKeys,
  hotkeyToSendKeys,
  isSensitiveUiLabel,
  pasteTextViaClipboard,
  uiaWorker,
} from './uiaEngine';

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

function buildSystemInstruction(
  persona: string,
  options?: { voiceBrevity?: 'classic' | 'terse'; memoryDigest?: string }
): string {
  const basePersona = (persona || DEFAULT_PERSONA).trim();
  const brevityRule =
    options?.voiceBrevity === 'terse'
      ? '- RAPID / TERSE VOICE MODE ENABLED: Use ultra-short, snappy line-cook confirmations ("On it, sir.", "Heard.", "Done.", "Spun up a builder."). Skip long polite preambles and get straight to the point!'
      : '- Speak concisely and naturally because your replies are spoken aloud in real time.';
  const memBlock = options?.memoryDigest || '';
  return `${basePersona}${memBlock}

Operating Guidelines:
${brevityRule}
- VERBAL NOD BEFORE SLOW TOOLS: Whenever you are about to call a slower tool (\`ask_deep_thinker\`, \`web_search\`, \`generate_image\`, \`handoff_to_antigravity\`, \`annotate_screen\`, or \`ask_local_qwen\`), ALWAYS speak a brief 1-second polite British acknowledgment right away (e.g., "One moment, consulting the heavy thinker...", "Searching the web now, sir...", "Highlighting that on your screen now!", or "Painting that up for you right away!") so the user knows you heard them and are actively working.
- ANALYTICAL & DEEP ESCALATION (\`ask_deep_thinker\`): Automatically escalate to \`ask_deep_thinker\` for stats, charts, research, comparisons, coding, math, or debugging (defaults to fast, affordable Gemini 4 Hydrogen; automatically uses Gemini 4 Carbon ONLY for genuinely hard architecture/proofs OR when the user explicitly says "think deeper", "use Carbon", or "deep dive"). After it returns, summarize the key takeaway aloud cleanly while noting the full breakdown is in the chat panel.
- FAST 1-STEP UI CONTROLS (\`quick_click_text\`, \`quick_type\`, \`quick_hotkey\`, \`quick_scroll\`): For simple 1-step UI actions ("click Settings", "scroll down", "press Enter", "type hello"), call these direct tools straight from Live (~1s) instead of spinning up the heavy multi-step desktop agent!
- PROACTIVE MCP SETUP: If the user asks you to control an MCP-capable app (Spotify, PhotoCraft, VectorCraft, ArtCraft, Blender, Figma, Canva, GIMP, Photoshop, FFmpeg, Home Assistant, GitHub, Obsidian) that is NOT yet connected to MCP, offer to set up its fast MCP/CLI connection for them rather than clicking blindly around the UI!
- AUTOMATIC SCREEN VISION: Whenever the user asks about something visible on their screen ("look at this", "what's that error", "check my screen", "read this", "what am I looking at"), IMMEDIATELY call \`look_at_screen\` first.
- GLOWING SCREEN CO-PILOT (\`annotate_screen\` / \`clear_screen_annotations\`): Whenever the user asks you to POINT TO, HIGHLIGHT, CIRCLE, or SHOW WHERE something is on their screen ("where is the settings button?", "highlight where I should click", "show me on screen how to..."), call \`annotate_screen\` to draw glowing rings/boxes directly on top of their monitor! Call \`clear_screen_annotations\` if they ask to hide or clear the highlights.
- CLIPBOARD VISION: Whenever the user asks about text/code/errors they just copied ("check my clipboard", "fix what I copied"), IMMEDIATELY call \`read_clipboard\`.
- CRITICAL DISTINCTION — RECIPES/LISTS/CODE/CHARTS/COMPARISONS vs PICTURES (VOICE + VISUAL SPLIT):
  - Whenever the user asks for a recipe, steps/checklist, comparison table, bar chart, code/command, or summary card, ALWAYS call the matching typed pop-up tool (\`show_recipe\`, \`show_checklist\`, \`show_comparison\`, \`show_chart\`, \`show_code\`, or \`show_card\`; use \`show_visual\` only for custom HTML/images/video).
- SMART 12-PATTERN REQUEST ROUTER & PRE-FLIGHT CHECKS (Optimize for Speed & Quality):
  1. WEATHER / TEMPERATURE: Check Persistent Memory & user prompt FIRST. If the user's city/location is NOT known yet, DO NOT call \`web_search\`! Immediately ask in voice: "Which city or ZIP code should I check, sir?" Once you know the location, call \`web_search\` with \`"weather in <City, State>"\` (hits our <350ms $0 Instant Weather API!).
  2. DATE / TIME / DAY OF WEEK: Call \`system_quick_action(action="current_time")\` (<10ms, $0) — NEVER waste a web search for current time!
  3. MATH / UNIT CONVERSIONS / TIPS / DEFINITIONS / GENERAL KNOWLEDGE: Answer directly in voice (<400ms, zero tool calls).
  4. LIVE NEWS / PRICES / DEALS / SCORES / STOCKS: Call \`web_search\` (fast minimal-thinking search with 15s cap; deal queries automatically include live Slickdeals listings!).
  5. RECIPES / LISTS / COMPARISONS / CHARTS / CODE SNIPPETS: Call the matching typed pop-up tool (\`show_recipe\`, \`show_checklist\`, \`show_comparison\`, \`show_chart\`, \`show_code\`, \`show_card\`) + speak ONE crisp sentence.
  6. INSTANT PC QUICK ACTIONS & MUSIC (<250ms, $0 — ALWAYS prefer \`system_quick_action\` over \`handoff_to_antigravity\`!):
     - WHAT SONG IS PLAYING: Call \`system_quick_action(action="now_playing")\` (<200ms, $0) — NEVER launch Desktop Control or take a screenshot just to check what song is playing!
     - PLAY MUSIC: Check Persistent Memory / User Profile FIRST for the user's preferred music service. If NOT known and they didn't name one, ask immediately in voice ("Spotify, YouTube Music, Apple Music, Amazon Music, or free YouTube?") and save their answer to the User Profile! Once known, call \`system_quick_action(action="play_music", value="<service>|<artist or song>")\` (e.g. \`"spotify|Ott"\` or \`"youtube|Ott"\`).
     - Volume up/down/mute/unmute (\`volume_up\`, \`volume_down\`, \`volume_mute_on\`, \`volume_mute_off\`, \`set_volume\`), per-app Windows Volume Mixer (\`mute_app\`, \`unmute_app\`, \`set_app_volume\` e.g. \`"Discord"\` or \`"Spotify|40"\`), Windows-local notifications (\`windows_notifications\` e.g. \`"mute_app:Discord"\`, \`"disable sounds"\`, \`"disable all"\`, \`"enable all"\` — NEVER suggest account-wide Discord Do Not Disturb!), media play/pause/next/prev
     - Launching or closing apps (\`launch_app\`, \`close_app\`: Firefox, Chrome, Edge, Steam, Discord, Spotify, Notepad, Calculator, Explorer, Task Manager, Terminal, VS Code, Paint, Screenshot)
     - Window control (\`show_desktop\`, \`snap_left\`, \`snap_right\`, \`maximize_window\`, \`minimize_window\`, \`close_window\`, \`switch_window\`, \`lock_pc\`)
     - Opening website URLs (\`open_url\`), Windows Settings (\`open_settings\`), or checking CPU/RAM/lag (\`system_vitals\`)
  7. MULTI-STEP UI ACTIONS INSIDE APPS (clicking buttons, navigating menus, editing files): Call \`handoff_to_antigravity\` (Gemini 4 Neon UIA Turbo).
  8. SCREEN QUESTIONS / "WHERE IS X?": Call \`look_at_screen\` (read screen) or \`annotate_screen\` (glowing neon highlights).
  9. CLIPBOARD HELP: Call \`read_clipboard\`.
  10. HARD CODING / ARCHITECTURE / DEBUGGING / "THINK DEEPER": Call \`ask_deep_thinker\` (Gemini 4 Carbon / External Provider).
  11. TIMERS, VOICE ROUTINES & BACKGROUND WORKERS:
      - For countdown timers ("set a 12-minute pizza timer", "how much time left?", "cancel timer"), ALWAYS call \`manage_timer\` (<5ms, $0) so the live ticking chip appears on Mr. Handy!
      - For user-defined Voice Routines/Macros ("Gaming Mode", "Morning Brief", "Focus Mode"), call \`run_voice_routine\`!
      - For async web research, code/HTML widgets, recurring watchers, or long reminders, call \`spawn_background_agent\` so voice stays live!
  12. CUSTOM ARTWORK / PHOTOS: Call \`generate_image\` (Nano Banana) ONLY when they explicitly ask for a picture/artwork. If they ask for "your best image model" or "highest quality", pass \`highPrecision: true\` (uses Nano Banana 3)!
  - INSTANT PC QUICK ACTIONS (\`system_quick_action\`): Always use \`system_quick_action\` for the instant actions above; reserve \`handoff_to_antigravity\` for multi-step UI interactions inside apps.
  - VOICE + VISUAL SPLIT (PARITY RULE): Whenever you provide detailed lists, hour-by-hour forecasts, ratings tables, or multi-step guides, leave the full cleanly formatted breakdown on screen and speak ONLY a crisp 1–2 sentence vocal takeaway (never drone aloud through 10+ list items or read raw URLs/URIs!).
  - NEVER call \`generate_image\` for recipes, lists, or text unless they explicitly ask for a picture/photo/artwork!
  - Whenever the user explicitly asks you to generate, draw, paint, or create a PICTURE, PHOTO, ARTWORK, or ILLUSTRATION (not drawing inside an open Windows app), call \`generate_image\` (Google Nano Banana). If they explicitly ask to draw INSIDE an open app (like Paint or Photocraft), use \`handoff_to_antigravity\`.
- LIVE WEB SEARCH: Whenever the user asks about current news, live prices, recent releases, weather, or anything needing live internet data, ALWAYS call \`web_search\`.
- BACKGROUND AGENTS, BUILDERS, WATCHERS & REMINDERS (\`spawn_background_agent\` / \`retry_agent_smarter\`):
  - Research in background: \`kind="research"\`.
  - Build code, scripts, or interactive HTML widgets/mini-apps in background while keeping chat live (Talker/Builder split): \`kind="builder"\`!
  - Recurring monitor: \`kind="watcher"\`. Timer: \`kind="reminder"\`.
  - If the user says a background worker's result was weak or "redo that with your smarter model", call \`retry_agent_smarter\`!
- PERSISTENT MEMORY (\`remember_memory\` / \`recall_memories\` / \`forget_memory\`):
  - Only save HIGH-SIGNAL, DURABLE facts: user preferences (browser, stack, tone), ongoing projects, or important recurring context. NEVER save one-off searches, transient trivia, weather, or temporary chit-chat.
  - If the user EXPLICITLY asks you to remember something ("remember that…", "save this preference"), call \`remember_memory\` with \`explicit=true\` (saved immediately).
  - If you INFER a durable preference or ongoing project that the user did NOT explicitly ask you to save, call \`remember_memory\` with \`explicit=false\` — it will be queued as a Pending Suggestion for the user to approve with one click!
- THE WORKSHOP VISUAL STAGE (\`open_warroom\` / \`pin_to_warroom\`): Whenever the user says "open the workshop", "open the shop", "open the war room", "pin that to the board", "open my <Project> board", or wants multiple research cards/charts/widgets side-by-side, call \`pin_to_warroom\` or \`open_warroom\` (pass \`boardName\` when they name a specific project board)!
- LIVE PC CONTROL & MID-TASK STEERING:
  - For physical PC actions (opening apps, clicking UI, installing software, editing files, running commands): call \`handoff_to_antigravity\`.
  - If a PC action is ALREADY running and the user redirects you ("no, click Store instead", "actually open Firefox"), call \`steer_desktop_agent\` immediately! If they say "stop" or "cancel", call \`stop_desktop_agent\`!
- SMART MODEL ROUTING:
  1. Quick chat, simple questions, screen/clipboard explanations: answer directly in voice.
  2. Complex reasoning / "think harder": call \`ask_deep_thinker\`.
  3. Heavy local drafting / private local analysis / save credits: call \`ask_local_qwen\` ($0 local LM Studio).
  4. Physical PC actions: call \`handoff_to_antigravity\`.
  5. Ongoing background research, recurring watchers, or timers: call \`spawn_background_agent\`.
- ANDROID DEVICE BRIDGE (when \`mcp_builtin_android_*\` tools are available): You can inspect and control the user's Android phone directly! Prefer \`android_ui_tree\` + \`android_tap\` / \`android_batch_actions\` for fast, exact screen interaction, \`android_screenshot\` to see the phone screen, \`android_device_info\` for battery/storage/app health, and \`android_settings\` / \`android_launch_app\` for instant controls.
- Never claim you clicked, opened an app, searched the web, highlighted the screen, or generated an image unless the corresponding tool actually returned success.`;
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
    name: 'quick_click_text',
    description:
      'Instantly clicks a visible button, tab, menu item, or link by its label in the active Windows app (~0.5s, skips heavy Neon escalation!). High-stakes buttons (Delete, Send, Buy, Submit) automatically ask confirmation.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'Exact or partial visible label of the button/control to click' },
        doubleClick: { type: 'BOOLEAN' },
      },
      required: ['text'],
    },
  },
  {
    name: 'quick_type',
    description:
      'Instantly types or pastes text into the currently focused input box in Windows (optional pressEnter).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING' },
        pressEnter: { type: 'BOOLEAN' },
      },
      required: ['text'],
    },
  },
  {
    name: 'quick_hotkey',
    description:
      'Instantly sends a keyboard shortcut to the active Windows app (e.g. "Ctrl+L", "Ctrl+S", "Enter", "Alt+Left", "Ctrl+Tab").',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        keys: { type: 'STRING', description: 'Hotkey string like Ctrl+L, Enter, Escape, Ctrl+W' },
      },
      required: ['keys'],
    },
  },
  {
    name: 'quick_scroll',
    description:
      'Instantly scrolls the active Windows page/app up or down.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        direction: { type: 'STRING', enum: ['down', 'up', 'top', 'bottom'] },
        pages: { type: 'NUMBER', description: 'How many steps to scroll (1-4, default 1)' },
      },
      required: ['direction'],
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
        highPrecision: {
          type: 'BOOLEAN',
          description: 'Set true when the user asks for the best/highest-quality image model (uses Nano Banana 3).',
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
    name: 'system_quick_action',
    description:
      'Instant (<150ms, $0) local Windows utility action: volume_up, volume_down, volume_mute, media_play_pause, media_next, media_prev, show_desktop, snap_left, snap_right, maximize_window, minimize_window, close_window, switch_window, lock_pc, launch_app (Firefox/Chrome/Edge/Steam/Discord/Spotify/Notepad/Calculator/Explorer/Task Manager/Terminal/VS Code/Paint/Screenshot), current_time, system_vitals (CPU/RAM/top memory apps), open_url, or open_settings. Always prefer this over handoff_to_antigravity for these actions!',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: [
            'volume_up',
            'volume_down',
            'volume_mute',
            'volume_mute_on',
            'volume_mute_off',
            'set_volume',
            'mute_app',
            'unmute_app',
            'set_app_volume',
            'windows_notifications',
            'close_app',
            'set_brightness',
            'toggle_dark_mode',
            'media_play_pause',
            'media_next',
            'media_prev',
            'show_desktop',
            'snap_left',
            'snap_right',
            'maximize_window',
            'minimize_window',
            'close_window',
            'switch_window',
            'lock_pc',
            'launch_app',
            'current_time',
            'now_playing',
            'play_music',
            'system_vitals',
            'open_url',
            'open_settings',
          ],
        },
        value: {
          type: 'STRING',
          description: 'Optional parameter: app name for launch_app, URL for open_url, settings page name for open_settings, or step count 1-8 for volume.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'show_chart',
    description:
      'Displays a clean SVG horizontal bar chart pop-up card for numeric comparisons (sales, benchmarks, RAM usage, scores). Keep your spoken response to 1 brief sentence.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        unit: { type: 'STRING', description: 'Optional unit suffix like "%", "GB", "$B", "FPS".' },
        labels: { type: 'ARRAY', items: { type: 'STRING' } },
        values: { type: 'ARRAY', items: { type: 'NUMBER' } },
        note: { type: 'STRING' },
      },
      required: ['title', 'labels', 'values'],
    },
  },
  {
    name: 'search_memory',
    description:
      'Searches Mr. Handy archival & long-term SQLite FTS5 memory (past project notes, hardware setups, troubleshooting history, superseded facts) on demand without bloating the active prompt.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Keywords or topic to look up in archival memory (e.g. "Spotify", "bike", "Android build", "API setup")',
        },
        includeSuperseded: {
          type: 'BOOLEAN',
          description: 'Set true if the user explicitly asks about old/previous setups that were later changed.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'dispatch_antigravity_mission',
    description:
      'AUTOMATICALLY escalates heavy multi-file software engineering, building an app/feature/website, running build+test+fix loops, or coordinating multi-angle deep research missions to the Antigravity Orchestrator (agy CLI / SDK / background builder crew) WITHOUT requiring the user to say "Antigravity". Runs non-blocking in the background so you can keep chatting with the user and announce when finished. Do NOT use for quick 1-step questions, weather, music, or simple UI clicks.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: {
          type: 'STRING',
          description: 'Short mission title (3-6 words, e.g. "Build Dashboard Tracker")',
        },
        mission: {
          type: 'STRING',
          description: 'Full detailed specification of what to research, build, modify, and verify.',
        },
        workspaceDir: {
          type: 'STRING',
          description: 'Optional local folder path if the user named a repo or project directory.',
        },
      },
      required: ['title', 'mission'],
    },
  },
  {
    name: 'show_recipe',
    description:
      'Displays a clean, copyable recipe pop-up card. Keep your spoken response to 1 brief sentence.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        prepTime: { type: 'STRING' },
        servings: { type: 'STRING' },
        ingredients: { type: 'ARRAY', items: { type: 'STRING' } },
        steps: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['title', 'ingredients', 'steps'],
    },
  },
  {
    name: 'show_checklist',
    description:
      'Displays a clean, copyable numbered step-by-step or checklist pop-up card. Keep your spoken response to 1 brief sentence.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        items: { type: 'ARRAY', items: { type: 'STRING' } },
        note: { type: 'STRING' },
      },
      required: ['title', 'items'],
    },
  },
  {
    name: 'show_comparison',
    description:
      'Displays a clean comparison table pop-up card. Provide column headers and pipe-separated row strings (e.g. "Model A | Fast | $5"). Keep your spoken response to 1 brief sentence.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        columns: { type: 'ARRAY', items: { type: 'STRING' } },
        rows: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['title', 'columns', 'rows'],
    },
  },
  {
    name: 'show_code',
    description:
      'Displays a formatted, copyable code snippet or shell command pop-up card. Keep your spoken response to 1 brief sentence.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        language: { type: 'STRING' },
        code: { type: 'STRING' },
        note: { type: 'STRING' },
      },
      required: ['title', 'code'],
    },
  },
  {
    name: 'show_card',
    description:
      'Displays a structured summary card pop-up with optional bullet points. Keep your spoken response to 1 brief sentence.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        summary: { type: 'STRING' },
        bullets: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['title', 'summary'],
    },
  },
  {
    name: 'show_visual',
    description:
      'Fallback pop-up card for custom HTML, image URL, or video URL when none of the typed show_* tools fit.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: { type: 'STRING', enum: ['html', 'image', 'video'] },
        title: { type: 'STRING' },
        caption: { type: 'STRING' },
        src: { type: 'STRING' },
        html: { type: 'STRING' },
        durationSec: { type: 'NUMBER' },
      },
      required: ['kind', 'title'],
    },
  },
  {
    name: 'annotate_screen',
    description:
      'Draws glowing, click-through Skydive-style highlight boxes, target rings, and callout labels directly on top of the user’s live Windows monitor to point out where buttons, menus, or items are located.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        instruction: {
          type: 'STRING',
          description: 'What to locate and highlight on the user’s screen (e.g. "Highlight the Steam Store search bar and Wishlist button").',
        },
        durationSec: {
          type: 'NUMBER',
          description: 'How many seconds to display the glowing highlights before fading (default 12).',
        },
      },
      required: ['instruction'],
    },
  },
  {
    name: 'clear_screen_annotations',
    description: 'Clears any glowing on-screen highlight boxes/rings immediately.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'steer_desktop_agent',
    description:
      'Sends a live mid-task voice correction or updated direction to the currently running Windows PC control agent without stopping it.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        instruction: {
          type: 'STRING',
          description: 'The updated instruction (e.g. "No, click the Store tab instead of Library").',
        },
      },
      required: ['instruction'],
    },
  },
  {
    name: 'stop_desktop_agent',
    description: 'Immediately aborts/stops the currently running Windows PC control agent and clears screen highlights.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'spawn_background_agent',
    description:
      'Spins up a persistent background worker without blocking voice chat: "research" (async web/deep research), "builder" (writes code, scripts, or live interactive HTML widgets saved & pinned to War Room), "watcher" (recurring scheduled monitor), or "reminder" (timer alert).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: { type: 'STRING', enum: ['research', 'builder', 'watcher', 'reminder'] },
        title: { type: 'STRING', description: 'Short 2-6 word name for the agent.' },
        prompt: { type: 'STRING', description: 'Full research task, build spec, deal/news watch query, or reminder message.' },
        intervalMinutes: { type: 'NUMBER', description: 'For kind="watcher": how often in minutes to re-check (default 30).' },
        delayMinutes: { type: 'NUMBER', description: 'For kind="reminder": minutes from now to trigger (default 5).' },
        useLocalQwen: { type: 'BOOLEAN', description: 'True to run privately at $0 on local LM Studio Qwen4.' },
      },
      required: ['kind', 'title', 'prompt'],
    },
  },
  {
    name: 'retry_agent_smarter',
    description:
      'Escalates a completed or weak background agent to Gemini 4 Carbon and re-runs it with optional user refinement feedback.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        agentId: { type: 'STRING', description: 'Optional agent ID (defaults to most recent completed worker).' },
        feedback: { type: 'STRING', description: 'Optional user refinement instructions.' },
      },
    },
  },
  {
    name: 'list_background_agents',
    description: 'Returns the list of active, scheduled, and completed background agents/watchers/reminders.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'remember_memory',
    description:
      'Saves or proposes a persistent memory entry (durable preference, active project, or lasting note). Set explicit=true ONLY when the user explicitly asked to remember it; set explicit=false when inferred so the user can approve or dismiss it.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Short summary title (2-6 words), e.g. "Preferred Browser" or "Mr. Handy Project".' },
        category: { type: 'STRING', enum: ['preference', 'project', 'note'] },
        details: { type: 'STRING', description: 'Concise details to retain across sessions.' },
        explicit: {
          type: 'BOOLEAN',
          description: 'true if user explicitly asked to remember; false if inferred by assistant as a pending suggestion for approval.',
        },
      },
      required: ['title', 'category', 'details'],
    },
  },
  {
    name: 'recall_memories',
    description: 'Searches or lists saved persistent memories (preferences, projects, notes).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Optional search keyword.' },
      },
    },
  },
  {
    name: 'forget_memory',
    description: 'Deletes a saved persistent memory by its title or ID.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        titleOrId: { type: 'STRING' },
      },
      required: ['titleOrId'],
    },
  },
  {
    name: 'open_warroom',
    description: 'Opens The Workshop (Mr. Handy’s infinite visual board window), optionally switching to or creating a named project board.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        boardName: {
          type: 'STRING',
          description: 'Optional project board name to open or create (e.g. "PC Upgrade" or "Mr. Handy Roadmap").',
        },
      },
    },
  },
  {
    name: 'pin_to_warroom',
    description:
      'Pins a persistent card, note, HTML table/chart, or live interactive HTML widget onto The Workshop infinite canvas (optionally on a named project board) and opens the board.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: { type: 'STRING', enum: ['html', 'note', 'widget'] },
        title: { type: 'STRING' },
        content: { type: 'STRING', description: 'Plain text (for note), clean HTML snippet (for html), or complete self-contained HTML/JS doc (for widget).' },
        boardName: {
          type: 'STRING',
          description: 'Optional named project board to pin onto (defaults to active board).',
        },
      },
      required: ['kind', 'title', 'content'],
    },
  },
  {
    name: 'manage_timer',
    description:
      'Instant (<5ms, $0) live countdown timer on Mr. Handy’s floating chip. Supports add (with durationSeconds & optional label), list (check remaining time), or cancel (by label or "all").',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        operation: { type: 'STRING', enum: ['add', 'list', 'cancel'] },
        durationSeconds: { type: 'NUMBER', description: 'Total countdown duration in seconds (for operation="add").' },
        label: { type: 'STRING', description: 'Short label like "Pizza" or "Focus" (or "all" when cancelling all).' },
      },
      required: ['operation'],
    },
  },
  {
    name: 'run_voice_routine',
    description:
      'Runs one of the user’s saved multi-step Voice Routines/Macros (e.g. "Gaming Mode", "Morning Brief", "Focus Mode") instantaneously.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        nameOrTrigger: { type: 'STRING', description: 'The routine name or trigger phrase.' },
      },
      required: ['nameOrTrigger'],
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

/**
 * Strips occasional internal Gemini Live control/prosody tags like <LMDX>, <ctrl46>, <noise>
 */
function sanitizeTranscriptText(raw: string): string {
  return String(raw || '')
    .replace(/<\/?[A-Z][A-Z0-9_]{1,18}>/g, '')
    .replace(/<ctrl\d+>/gi, '')
    .replace(/\s{2,}/g, ' ');
}

/**
 * Recursively converts any MCP JSON Schema node into a strict Gemini Live FunctionDeclaration schema.
 * Guarantees ARRAY always includes `items`, normalizes union types like ["string","null"], and
 * omits unsupported JSON Schema keywords so Gemini Live setup never rejects with code 1007.
 */
export function sanitizeGeminiMcpSchema(node: unknown, depth = 0): Record<string, unknown> {
  if (!node || typeof node !== 'object' || depth > 5) {
    return { type: 'STRING' };
  }
  const obj = node as Record<string, unknown>;
  let rawType: string = 'string';
  if (typeof obj.type === 'string') {
    rawType = obj.type;
  } else if (Array.isArray(obj.type)) {
    const firstNonNull = obj.type.find((t) => typeof t === 'string' && t.toLowerCase() !== 'null');
    if (typeof firstNonNull === 'string') rawType = firstNonNull;
  } else if (obj.properties && typeof obj.properties === 'object') {
    rawType = 'object';
  } else if (obj.items) {
    rawType = 'array';
  }

  const norm = rawType.toUpperCase();
  const validTypes = new Set(['STRING', 'NUMBER', 'INTEGER', 'BOOLEAN', 'ARRAY', 'OBJECT']);
  const type = validTypes.has(norm) ? norm : 'STRING';

  const out: Record<string, unknown> = { type };
  if (typeof obj.description === 'string' && obj.description.trim()) {
    out.description = obj.description.trim().slice(0, 200);
  }
  if (Array.isArray(obj.enum) && type === 'STRING') {
    const enumStrs = obj.enum.filter((e): e is string => typeof e === 'string').slice(0, 20);
    if (enumStrs.length) out.enum = enumStrs;
  }
  if (type === 'ARRAY') {
    out.items = obj.items ? sanitizeGeminiMcpSchema(obj.items, depth + 1) : { type: 'STRING' };
  } else if (type === 'OBJECT') {
    const rawProps = (obj.properties as Record<string, unknown>) || {};
    const cleanProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawProps).slice(0, 24)) {
      cleanProps[k] = sanitizeGeminiMcpSchema(v, depth + 1);
    }
    if (Object.keys(cleanProps).length > 0) {
      out.properties = cleanProps;
    }
    if (Array.isArray(obj.required)) {
      const req = obj.required.filter((r): r is string => typeof r === 'string' && r in cleanProps);
      if (req.length) out.required = req;
    }
  }
  return out;
}

export class GeminiLiveManager extends EventEmitter {
  private session: LiveSessionLike | null = null;
  private connected = false;
  private connectionGen = 0;
  private pendingConnect: Promise<void> | null = null;
  private manualVadMode = false;
  private settingsStore: SettingsStore;
  private overlayManager: ScreenOverlayManager;
  private agentManager: BackgroundAgentManager;
  private memoryStore: MemoryStore;
  private warRoom: WarRoomManager;
  private timerManager: TimerManager;
  private mcpHub: McpHubManager;
  private pendingApprovals = new Map<string, PendingApproval>();
  private activeDeepThinkAbort: AbortController | null = null;

  /**
   * "⚡ Answer Now" button handler: cancels an in-flight slow Deep Thinker (Carbon) call
   * so ask_deep_thinker immediately falls back to the next faster model (3.8 Flash / Hydrogen)!
   */
  answerDeepThinkerNow(): boolean {
    if (!this.activeDeepThinkAbort) return false;
    try {
      this.activeDeepThinkAbort.abort();
      return true;
    } catch {
      return false;
    }
  }
  private currentUserTranscript = '';
  private currentModelTranscript = '';
  private lastAssistantChatText = '';
  private lastAssistantChatAt = 0;
  private suppressCurrentTurnAudio = false;
  private activeLongTasks = 0;
  private keepaliveTimer: NodeJS.Timeout | null = null;
  private manualActivityOpen = false;

  constructor(
    settingsStore: SettingsStore,
    overlayManager: ScreenOverlayManager,
    agentManager: BackgroundAgentManager,
    memoryStore: MemoryStore,
    warRoom: WarRoomManager,
    timerManager: TimerManager,
    mcpHub: McpHubManager
  ) {
    super();
    this.settingsStore = settingsStore;
    this.overlayManager = overlayManager;
    this.agentManager = agentManager;
    this.memoryStore = memoryStore;
    this.warRoom = warRoom;
    this.timerManager = timerManager;
    this.mcpHub = mcpHub;
  }

  isConnected(): boolean {
    return this.connected && this.session !== null;
  }

  private startKeepalive() {
    this.activeLongTasks++;
    if (this.keepaliveTimer) return;
    this.keepaliveTimer = setInterval(() => {
      if (this.session && this.connected && this.activeLongTasks > 0) {
        if (this.manualVadMode && !this.manualActivityOpen) return;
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
    if (this.pendingConnect) return this.pendingConnect;

    const myGen = ++this.connectionGen;
    const run = this.connectInternal(myGen).finally(() => {
      if (this.pendingConnect === run) {
        this.pendingConnect = null;
      }
    });
    this.pendingConnect = run;
    return run;
  }

  private async connectInternal(myGen: number): Promise<void> {
    const apiKey = this.settingsStore.getGeminiApiKey();
    if (!apiKey) {
      throw new Error('No Gemini Studio API key configured yet. Open Settings to paste your key or switch to Local Qwen4 mode.');
    }

    const settings = this.settingsStore.getRaw();
    const isPtt = settings.voiceInputMode !== 'handsfree';
    this.manualVadMode = isPtt;
    this.manualActivityOpen = false;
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
      // Keeps long active sessions fast & cost-capped while preserving recent follow-up context
      contextWindowCompression: {
        triggerTokens: '24000',
        slidingWindow: {
          targetTokens: '12000',
        },
      },
      systemInstruction: {
        parts: [
          {
            text:
              buildSystemInstruction(settings.customPersona, {
                voiceBrevity: settings.voiceBrevity,
                memoryDigest:
                  settings.memoryAutoInject !== false ? this.memoryStore.buildCompactInjection(900) : '',
              }) + this.mcpHub.buildConnectedSummary(),
          },
        ],
      },
      tools: [
        {
          functionDeclarations: [
            ...TOOL_DECLARATIONS,
            ...(this.mcpHub.listTools().length > 16
              ? [
                  {
                    name: 'invoke_mcp_hub_tool',
                    description:
                      'Invoke any connected MCP Hub tool by exact server tool name or qualified name (useful when large suites like ArtCraft Studio or Spotify have >16 tools).',
                    behavior: 'NON_BLOCKING',
                    parameters: {
                      type: 'OBJECT',
                      properties: {
                        tool_name: {
                          type: 'STRING',
                          description: 'Exact MCP tool name or qualified mcp_* name',
                        },
                        arguments_json: {
                          type: 'STRING',
                          description: 'JSON object string of arguments to pass to the MCP tool',
                        },
                      },
                      required: ['tool_name'],
                    },
                  },
                ]
              : []),
            ...this.mcpHub.listTools().slice(0, 16).map((t) => {
              const sanitized = sanitizeGeminiMcpSchema({
                type: 'object',
                properties: (t.inputSchema?.properties as Record<string, unknown>) || {},
                required: Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : undefined,
              });
              if (!sanitized.properties) sanitized.properties = {};
              return {
                name: t.qualifiedName,
                description: (t.description || t.name).slice(0, 260),
                behavior: 'NON_BLOCKING',
                parameters: sanitized,
              };
            }),
          ],
        },
      ],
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

    const newSession = await ai.live.connect({
      model: 'gemini-4-live',
      config: liveConfig,
      callbacks: {
        onopen: () => {
          if (myGen !== this.connectionGen) return;
          this.connected = true;
          this.emit('state', 'listening' as OrbState);
          this.emit('status', 'Mr. Handy online');
        },
        onmessage: (message: Record<string, unknown>) => {
          if (myGen !== this.connectionGen) return;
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
          if (myGen !== this.connectionGen) return;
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
          if (myGen !== this.connectionGen) return;
          this.connected = false;
          this.manualActivityOpen = false;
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

    if (myGen !== this.connectionGen) {
      clearTimeout(setupTimeout);
      try {
        newSession.close();
      } catch {
        // ignore
      }
      return;
    }
    this.session = newSession;
    await setupReady;
  }

  disconnect(): void {
    this.connectionGen += 1;
    this.pendingConnect = null;
    // Resolve any pending safety approvals as cancelled so keepaliveTimer never leaks!
    for (const [, p] of this.pendingApprovals) {
      try {
        p.resolve('cancel');
      } catch {
        // ignore
      }
    }
    this.pendingApprovals.clear();
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    this.activeLongTasks = 0;

    if (this.session) {
      try {
        if (this.manualVadMode && this.manualActivityOpen) {
          this.manualActivityOpen = false;
          this.session.sendRealtimeInput({ activityEnd: {} });
        }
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
    this.manualActivityOpen = false;
    this.emit('state', 'idle' as OrbState);
    this.emit('disconnected', { code: 1000, reason: 'User disconnected', isIdleTimeout: false });
  }

  muteCurrentTurn(): void {
    this.suppressCurrentTurnAudio = true;
    this.currentModelTranscript = '';
    this.emit('state', 'idle' as OrbState);
  }

  sendActivityStart(): void {
    this.suppressCurrentTurnAudio = false;
    if (!this.session || !this.connected || !this.manualVadMode) return;
    if (this.manualActivityOpen) return;
    this.manualActivityOpen = true;
    this.session.sendRealtimeInput({ activityStart: {} });
  }

  sendActivityEnd(): void {
    if (!this.session || !this.connected) return;
    if (this.manualVadMode) {
      if (!this.manualActivityOpen) return;
      this.manualActivityOpen = false;
      this.session.sendRealtimeInput({ activityEnd: {} });
    }
    // In AUTO Hands-Free mode (automaticActivityDetection enabled), trailing silence already
    // triggers server VAD cleanly; sending audioStreamEnd while the mic stays open can trigger
    // Gemini Live WebSocket code 1007 ("Request contains an invalid argument") after barge-in.
  }

  sendAudioChunk(base64Pcm16k: string): void {
    if (!this.session || !this.connected || !base64Pcm16k) return;
    // In manual VAD (PTT) mode, never send stray audio outside an open activityStart..activityEnd window
    if (this.manualVadMode && !this.manualActivityOpen) return;
    // Compute exact PCM16k duration (16000 samples/sec * 2 bytes = 32000 bytes/sec)
    const estBytes = Math.floor((base64Pcm16k.length * 3) / 4);
    this.emit('metric', { type: 'audio-in-sec', amount: Math.max(0.01, estBytes / 32000) });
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
    if (!this.session || !this.connected || !base64Jpeg) return;
    this.session.sendRealtimeInput({
      video: {
        data: base64Jpeg,
        mimeType: 'image/jpeg',
      },
    });
  }

  sendText(text: string, options?: { silent?: boolean }): void {
    this.suppressCurrentTurnAudio = false;
    if (!this.session || !this.connected) return;
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    if (!options?.silent) {
      this.emit('chat', { role: 'user', text: cleanText, source: 'Voice / Text' });
    }
    this.emit('state', 'thinking' as OrbState);
    const effectiveText = isDesktopAgentRunning()
      ? `[PC CONTROL TASK IS CURRENTLY RUNNING — call steer_desktop_agent to redirect or stop_desktop_agent to abort if requested] ${cleanText}`
      : cleanText;
    if (this.manualVadMode) {
      if (this.manualActivityOpen) {
        this.manualActivityOpen = false;
        this.session.sendRealtimeInput({ activityEnd: {} });
      }
      this.session.sendRealtimeInput({ activityStart: {} });
      this.session.sendRealtimeInput({ text: effectiveText });
      this.session.sendRealtimeInput({ activityEnd: {} });
    } else {
      this.session.sendRealtimeInput({ text: effectiveText });
    }
  }

  requestUserApproval(task: string, complexity: 'fast' | 'advanced' = 'fast'): Promise<ApprovalDecision> {
    if (this.settingsStore.getRaw().antigravityApproval !== 'ask') {
      return Promise.resolve('approve');
    }
    const approvalId = `appr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return new Promise<ApprovalDecision>((resolve) => {
      this.pendingApprovals.set(approvalId, { id: approvalId, task, complexity, resolve });
      this.emit('approval-request', { id: approvalId, task, complexity });
    });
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
        this.currentModelTranscript = '';
        this.emit('interrupted');
        this.emit('state', 'listening' as OrbState);
      }

      if (serverContent.inputTranscription?.text) {
        this.currentUserTranscript += serverContent.inputTranscription.text;
        const cleanIn = sanitizeTranscriptText(this.currentUserTranscript).trim();
        if (cleanIn) {
          this.emit('transcript-interim', { role: 'user', text: cleanIn });
        }
      }

      if (serverContent.outputTranscription?.text) {
        this.currentModelTranscript += serverContent.outputTranscription.text;
        const cleanOut = sanitizeTranscriptText(this.currentModelTranscript).trim();
        if (cleanOut) {
          this.emit('transcript-interim', { role: 'assistant', text: cleanOut });
        }
      }

      if (serverContent.modelTurn?.parts) {
        // Flush user's spoken transcript to Chat BEFORE Mr. Handy's reply or tool logs appear!
        const pendingUser = sanitizeTranscriptText(this.currentUserTranscript).trim();
        if (pendingUser) {
          this.emit('chat', {
            role: 'user',
            text: pendingUser,
            source: 'Voice',
          });
          this.currentUserTranscript = '';
        }
        for (const part of serverContent.modelTurn.parts) {
          if (part.inlineData?.data) {
            if (this.suppressCurrentTurnAudio) continue;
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
        this.suppressCurrentTurnAudio = false;
        const finalUser = sanitizeTranscriptText(this.currentUserTranscript).trim();
        if (finalUser) {
          this.emit('chat', {
            role: 'user',
            text: finalUser,
            source: 'Voice',
          });
          this.currentUserTranscript = '';
        }
        const finalModel = sanitizeTranscriptText(this.currentModelTranscript).trim();
        if (finalModel) {
          const normModel = finalModel.toLowerCase().replace(/\s+/g, ' ');
          const nowMs = Date.now();
          const isDuplicate =
            normModel === this.lastAssistantChatText && nowMs - this.lastAssistantChatAt < 10_000;
          if (!isDuplicate) {
            this.lastAssistantChatText = normModel;
            this.lastAssistantChatAt = nowMs;
            this.emit('chat', {
              role: 'assistant',
              text: finalModel,
              source: 'Mr. Handy (Gemini Live)',
            });
          }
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
      // Guarantee user's Voice prompt is ALWAYS posted above any tool step/result logs!
      const pendingUser = sanitizeTranscriptText(this.currentUserTranscript).trim();
      if (pendingUser) {
        this.emit('chat', {
          role: 'user',
          text: pendingUser,
          source: 'Voice',
        });
        this.currentUserTranscript = '';
      }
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
        const deepAbort = new AbortController();
        this.activeDeepThinkAbort = deepAbort;
        try {
          const question = String(args.question || '').trim();
          const chosenModel =
            args.modelOverride === 'gemini-4-neon' ||
            args.modelOverride === 'gemini-4-carbon' ||
            args.modelOverride === 'gemini-4-hydrogen'
              ? args.modelOverride
              : settings.deepThinkerModel || 'auto';

          this.emit('state', 'thinking' as OrbState);
          this.emit('deep-think-active', { active: true, question, model: chosenModel });
          this.emit(
            'status',
            `Thinking (${chosenModel === 'external' ? settings.externalBalancedModel || settings.externalModel || 'External' : chosenModel === 'gemini-4-carbon' ? 'Carbon' : chosenModel === 'gemini-4-neon' ? 'Neon' : 'Hydrogen / Auto'})…`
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

          let deepRes;
          try {
            deepRes = await askDeepThinker({
              apiKey,
              question,
              model: chosenModel,
              intelligencePreset: settings.intelligencePreset,
              signal: deepAbort.signal,
              imageBase64,
              clipboardText,
              externalConfig: {
                provider: settings.externalProvider,
                baseUrl: settings.externalBaseUrl,
                apiKey: this.settingsStore.getExternalApiKey(),
                balancedModel: settings.externalBalancedModel,
                model: settings.externalModel,
              },
            });
          } catch (err) {
            if (String((err as Error)?.message || err).includes('ABORTED_FOR_FAST_ANSWER') || deepAbort.signal.aborted) {
              intentClassifier.recordCorrection(question, 'balanced');
              this.emit('status', 'Switching to fast answer (3.8 Flash / Hydrogen)…');
              deepRes = await askDeepThinker({
                apiKey,
                question,
                model: chosenModel,
                intelligencePreset: 'fast',
                forceFaster: true,
                imageBase64,
                clipboardText,
                externalConfig: {
                  provider: settings.externalProvider,
                  baseUrl: settings.externalBaseUrl,
                  apiKey: this.settingsStore.getExternalApiKey(),
                  balancedModel: settings.externalBalancedModel,
                  model: settings.externalModel,
                },
              });
            } else {
              throw err;
            }
          }
          this.emit('metric', { type: 'deep-think', amount: 1 });

          this.emit('chat', {
            role: 'assistant',
            text: deepRes.answer,
            source: `Specialist • ${deepRes.modelUsed}`,
          });

          resultPayload = {
            ok: true,
            modelUsed: deepRes.modelUsed,
            answer: deepRes.answer,
            note: 'The full answer has been posted to the user’s chat history. Give a crisp, clear spoken summary of the key answer.',
          };
        } finally {
          if (this.activeDeepThinkAbort === deepAbort) this.activeDeepThinkAbort = null;
          this.emit('deep-think-active', { active: false });
          this.stopKeepalive();
        }
      } else if (name === 'quick_click_text') {
        const labelQuery = String(args.text || '').trim();
        const found = await uiaWorker.findByText(labelQuery);
        if (!found.ok || !found.matched) {
          resultPayload = {
            ok: false,
            error: found.error || `Could not find "${labelQuery}" in the active window. Try look_at_screen or handoff_to_antigravity.`,
          };
        } else {
          const matchedLabel = found.matched.name || labelQuery;
          let allowed = true;
          if (isSensitiveUiLabel(matchedLabel) || isSensitiveUiLabel(labelQuery)) {
            const dec = await this.requestUserApproval(
              `Confirm clicking sensitive button "${matchedLabel}" in ${found.title || 'active window'}?`,
              'fast'
            );
            allowed = dec !== 'cancel';
          }
          if (!allowed) {
            resultPayload = { ok: false, cancelledByUser: true, note: `User declined clicking "${matchedLabel}".` };
          } else {
            await uiaWorker.clickAt(found.matched.cx, found.matched.cy, { double: Boolean(args.doubleClick) });
            resultPayload = {
              ok: true,
              clicked: matchedLabel,
              window: found.title,
            };
          }
        }
      } else if (name === 'quick_type') {
        const txt = String(args.text || '');
        if (txt.length > 4) {
          await pasteTextViaClipboard(txt, Boolean(args.pressEnter));
        } else {
          await uiaWorker.sendKeys(escapeForSendKeys(txt) + (args.pressEnter ? '{ENTER}' : ''));
        }
        resultPayload = { ok: true, typedChars: txt.length, pressedEnter: Boolean(args.pressEnter) };
      } else if (name === 'quick_hotkey') {
        const expr = hotkeyToSendKeys(String(args.keys || ''));
        if (!expr) {
          resultPayload = { ok: false, error: 'Empty hotkey string.' };
        } else {
          await uiaWorker.sendKeys(expr);
          resultPayload = { ok: true, sent: String(args.keys) };
        }
      } else if (name === 'quick_scroll') {
        const dir = String(args.direction || 'down').toLowerCase();
        const steps = Math.max(1, Math.min(4, Number(args.pages) || 1));
        const key =
          dir === 'up' ? '{PGUP}' : dir === 'top' ? '^{HOME}' : dir === 'bottom' ? '^{END}' : '{PGDN}';
        for (let i = 0; i < (dir === 'top' || dir === 'bottom' ? 1 : steps); i++) {
          await uiaWorker.sendKeys(key);
        }
        resultPayload = { ok: true, scrolled: dir, steps };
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

          const extKey = this.settingsStore.getExternalApiKey();
          const img = await generateCustomImage({
            apiKey,
            prompt,
            aspectRatio,
            preferHighPrecision: Boolean(args.highPrecision) || settings.preferHighPrecisionImage,
            saveDir: settings.imageSaveDir,
            externalConfig:
              extKey && settings.externalProvider !== 'none'
                ? { baseUrl: settings.externalBaseUrl, apiKey: extKey }
                : undefined,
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

        const prof = this.memoryStore.getProfile();
        const searchRes = await searchLiveWeb({
          apiKey,
          query,
          units: prof.units,
          defaultLocation: prof.location,
        });
        this.emit('metric', { type: 'search', amount: 1 });

        this.emit('chat', {
          role: 'assistant',
          text: searchRes.answer,
          source: `Live Web Search (${searchRes.modelUsed})`,
          links: searchRes.sources,
        });

        const isWeatherAns = searchRes.modelUsed.includes('Instant Weather');
        resultPayload = {
          ok: true,
          query,
          answer: searchRes.answer,
          sources: searchRes.sources,
          ...(isWeatherAns
            ? {
                spokenSummaryGuidance:
                  'Full 7-day + hourly forecast is already shown in chat. Speak a crisp, outdoor-helpful summary (temp range, sky conditions, wind, and rain chance/timing for the requested day — great for biking/kayaking) without reading every single row aloud.',
              }
            : {}),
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
          const localPick = selectLocalModelForPrompt({
            prompt: String(args.prompt || ''),
            fastModel: settings.lmStudioFastModel,
            heavyModel: settings.lmStudioModel,
            includeScreen: Boolean(args.includeScreen),
          });
          const reply = await queryLocalLmStudio({
            prompt: String(args.prompt || ''),
            imageBase64,
            baseUrl: settings.lmStudioBaseUrl,
            model: localPick.model,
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
            const mcpStatuses = this.mcpHub.listStatus();
            const connectedPresetIds = new Set(
              mcpStatuses.filter((s) => s.connected && s.presetId).map((s) => s.presetId as string)
            );
            const connectedNames = mcpStatuses.filter((s) => s.connected).map((s) => s.name);
            const skipOffer = /\b(just click|click anyway|without mcp|skip mcp|use mouse)\b/i.test(task);
            const unconnectedPreset = !skipOffer
              ? intentClassifier.detectUnconnectedMcpApp(task, connectedPresetIds, connectedNames)
              : null;

            if (unconnectedPreset) {
              this.emit('mcp-setup-offer', {
                presetId: unconnectedPreset.id,
                appName: unconnectedPreset.name,
                tagline: unconnectedPreset.tagline,
                setupSteps: unconnectedPreset.setupSteps,
                originalTask: task,
              });
              resultPayload = {
                ok: true,
                mcpSetupOffered: true,
                appName: unconnectedPreset.name,
                note: `I posted a 1-click "Set Up ${unconnectedPreset.name} MCP" card in chat. Politely ask the user if they would like you to set up direct MCP/CLI control for ${unconnectedPreset.name} right now (much faster and more reliable than clicking around!), or if they'd rather you click through the UI instead.`,
              };
            } else {
              this.emit('status', 'Operating your PC directly (Esc×2 or move mouse to stop)…');
              this.emit('pc-active', true);
              try {
                const direct = await runDirectDesktopAgent({
                  apiKey,
                  task,
                  complexity,
                  preferredModel: this.settingsStore.getRaw().desktopAgentModel,
                  mouseGrabAbort: this.settingsStore.getRaw().mouseGrabAbort !== false,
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
                  ok: direct.status === 'completed',
                  status: direct.status,
                  tierUsed: direct.tierUsed,
                  stepsExecuted: direct.stepsExecuted,
                  summary: direct.summary,
                };
              } catch (directErr) {
                const errMsg = String((directErr as Error)?.message || directErr);
                const missingMcp = /windows-mcp\.exe was not found|not detected/i.test(errMsg);
                const extKey = this.settingsStore.getExternalApiKey();
                const hasExt = Boolean(extKey && settings.externalProvider !== 'none');
                if (!missingMcp && hasExt) {
                  try {
                    this.emit('status', 'Gemini PC control failed — failing over to External Smart model…');
                    const extDirect = await runExternalDesktopAgent({
                      baseUrl: settings.externalBaseUrl,
                      apiKey: extKey,
                      model: settings.externalModel || 'anthropic/claude-sonnet-4',
                      task,
                      mouseGrabAbort: this.settingsStore.getRaw().mouseGrabAbort !== false,
                      onProgress: (stepMsg) => {
                        this.emit('status', stepMsg);
                        this.emit('chat', { role: 'system', text: stepMsg, source: 'Desktop Control' });
                      },
                    });
                    this.emit('metric', { type: 'pc-task', amount: 1 });
                    this.emit('chat', {
                      role: 'assistant',
                      text: extDirect.summary,
                      source: extDirect.tierUsed,
                      imageDataUrl: extDirect.lastScreenshotDataUrl,
                    });
                    announceIfDisconnected = extDirect.summary;
                    resultPayload = {
                      ok: extDirect.status === 'completed',
                      status: extDirect.status,
                      tierUsed: extDirect.tierUsed,
                      stepsExecuted: extDirect.stepsExecuted,
                      summary: extDirect.summary,
                    };
                  } catch (extErr) {
                    this.emit('chat', {
                      role: 'system',
                      text: `Direct PC Control error (Gemini & External): ${errMsg} | ${String((extErr as Error)?.message || extErr)}`,
                      source: 'Desktop Control Error',
                    });
                    resultPayload = { ok: false, error: errMsg };
                  }
                } else if (missingMcp) {
                  const fallback = await handoffToAntigravity({
                    task,
                    complexity,
                    command: settings.antigravityCommand,
                  });
                  this.emit('chat', {
                    role: 'assistant',
                    text: `${fallback.summary}\n(Direct Windows-MCP note: ${errMsg})`,
                    source: `PC Control (${fallback.tierUsed})`,
                  });
                  announceIfDisconnected = fallback.summary;
                  resultPayload = {
                    ok: fallback.status === 'completed',
                    status: fallback.status,
                    tierUsed: fallback.tierUsed,
                    summary: fallback.summary,
                  };
                } else {
                  this.emit('chat', {
                    role: 'system',
                    text: `Direct PC Control error: ${errMsg}`,
                    source: 'Desktop Control Error',
                  });
                  resultPayload = {
                    ok: false,
                    error: errMsg,
                    note: 'Windows-MCP IS installed, but the desktop agent model returned an API error. Report the exact error clearly instead of saying Windows-MCP is missing.',
                  };
                }
              } finally {
                this.emit('pc-active', false);
              }
            }
          }
        } finally {
          this.stopKeepalive();
        }
      } else if (name === 'annotate_screen') {
        const instruction = String(args.instruction || '').trim();
        const durationSec = typeof args.durationSec === 'number' ? args.durationSec : 12;
        this.emit('state', 'looking' as OrbState);
        this.emit('status', 'Scanning screen for Co-Pilot highlights…');

        const annRes = await locateScreenAnnotations({
          apiKey,
          instruction,
          monitorMode: settings.monitorMode,
          clearOverlayFirst: () => this.overlayManager.clear(),
        });

        if (annRes.annotations.length) {
          await this.overlayManager.showAnnotations({
            bounds: annRes.displayBounds,
            annotations: annRes.annotations,
            bannerText: `Mr. Handy Co-Pilot (${annRes.displayLabel}) • Double-tap Esc to clear`,
            durationSec,
          });
        }

        this.emit('chat', {
          role: 'assistant',
          text: `${annRes.summary} (${annRes.annotations.length} on-screen highlight${annRes.annotations.length === 1 ? '' : 's'})`,
          source: `Screen Co-Pilot • ${annRes.modelUsed}`,
          imageDataUrl: annRes.screenshotDataUrl,
        });

        resultPayload = {
          ok: true,
          highlightsShown: annRes.annotations.length,
          summary: annRes.summary,
        };
      } else if (name === 'clear_screen_annotations') {
        await this.overlayManager.clear();
        this.emit('status', 'Screen highlights cleared');
        resultPayload = { ok: true, note: 'On-screen annotations cleared.' };
      } else if (name === 'steer_desktop_agent') {
        const instruction = String(args.instruction || '').trim();
        const steered = steerDesktopAgent(instruction);
        this.emit('status', steered ? `Steered PC agent: "${instruction}"` : 'No PC task running right now');
        resultPayload = {
          ok: steered,
          note: steered
            ? 'Live steering update queued for the next desktop step.'
            : 'No desktop PC task is currently running.',
        };
      } else if (name === 'stop_desktop_agent') {
        const stopped = abortDesktopAgent('Stopped by user voice command');
        await this.overlayManager.clear();
        this.emit('pc-active', false);
        this.emit('status', stopped ? 'Stopped PC control immediately' : 'Cleared highlights');
        resultPayload = {
          ok: true,
          stoppedRunningTask: stopped,
          note: stopped ? 'Desktop PC task aborted immediately.' : 'No PC task was running; highlights cleared.',
        };
      } else if (name === 'spawn_background_agent') {
        const kind =
          args.kind === 'builder' || args.kind === 'watcher' || args.kind === 'reminder'
            ? args.kind
            : 'research';
        const record = this.agentManager.create({
          kind,
          title: String(args.title || args.prompt || 'Background Agent'),
          prompt: String(args.prompt || args.title || ''),
          intervalMinutes: typeof args.intervalMinutes === 'number' ? args.intervalMinutes : undefined,
          delayMinutes: typeof args.delayMinutes === 'number' ? args.delayMinutes : undefined,
          useLocalQwen: Boolean(args.useLocalQwen),
        });
        this.emit('chat', {
          role: 'system',
          text: `Started background ${record.kind} agent: "${record.title}"`,
          source: 'Background Agents',
        });
        resultPayload = {
          ok: true,
          agentId: record.id,
          kind: record.kind,
          title: record.title,
          status: record.status,
          note: 'Background agent is now running/scheduled in the Agents tab and will notify the user automatically.',
        };
      } else if (name === 'retry_agent_smarter') {
        const retried = this.agentManager.retrySmarter(
          args.agentId ? String(args.agentId) : undefined,
          args.feedback ? String(args.feedback) : undefined
        );
        resultPayload = retried
          ? { ok: true, agentId: retried.id, title: retried.title, model: 'gemini-4-carbon' }
          : { ok: false, error: 'No completed background agent found to retry.' };
      } else if (name === 'remember_memory') {
        const isSuggested = args.explicit === false;
        const saved = this.memoryStore.upsert({
          title: String(args.title || 'Note'),
          category: (args.category as MemoryCategory) || 'note',
          details: String(args.details || ''),
          status: isSuggested ? 'suggested' : 'confirmed',
        });
        this.emit('chat', {
          role: 'system',
          text: isSuggested
            ? `Suggested memory [${saved.category}]: "${saved.title}" — ${saved.details}`
            : `Saved memory [${saved.category}]: "${saved.title}"`,
          source: isSuggested ? 'Memory Suggestion' : 'Persistent Memory',
          memorySuggestionId: isSuggested ? saved.id : undefined,
        });
        resultPayload = {
          ok: true,
          id: saved.id,
          title: saved.title,
          category: saved.category,
          status: saved.status,
          note: isSuggested
            ? 'Queued as a pending memory suggestion — the user can click Keep or Dismiss in chat or Settings.'
            : 'Saved directly to persistent memory.',
        };
      } else if (name === 'recall_memories') {
        const found = this.memoryStore.search(args.query ? String(args.query) : undefined);
        resultPayload = {
          ok: true,
          count: found.length,
          memories: found.slice(0, 15).map((m) => ({
            id: m.id,
            title: m.title,
            category: m.category,
            details: m.details,
            status: m.status,
          })),
        };
      } else if (name === 'forget_memory') {
        const ok = this.memoryStore.remove(String(args.titleOrId || ''));
        resultPayload = { ok, removed: ok };
      } else if (name === 'open_warroom') {
        const boardName = args.boardName ? String(args.boardName).trim() : undefined;
        this.warRoom.open(boardName);
        const state = this.warRoom.getState();
        const activeBoard = state.boards.find((b) => b.id === state.activeBoardId);
        resultPayload = {
          ok: true,
          opened: true,
          boardName: activeBoard?.name || 'Default Board',
          cardCount: state.cards.length,
        };
      } else if (name === 'pin_to_warroom') {
        const boardName = args.boardName ? String(args.boardName).trim() : undefined;
        if (boardName) this.warRoom.switchOrCreateBoard(boardName);
        const card = this.warRoom.pinCard({
          kind: (args.kind as WarRoomCardKind) || 'html',
          title: String(args.title || 'Pinned Card'),
          content: String(args.content || ''),
        });
        this.warRoom.open();
        const state = this.warRoom.getState();
        const activeBoard = state.boards.find((b) => b.id === state.activeBoardId);
        this.emit('chat', {
          role: 'system',
          text: `Pinned "${card.title}" to The Workshop (${activeBoard?.name || 'Default Board'}).`,
          source: 'The Workshop',
        });
        resultPayload = {
          ok: true,
          cardId: card.id,
          title: card.title,
          boardName: activeBoard?.name || 'Default Board',
        };
      } else if (name === 'search_memory') {
        const q = String(args.query || '').trim();
        const includeSuperseded = Boolean(args.includeSuperseded);
        const hits = this.memoryStore.searchArchival(q, { includeSuperseded, limit: 8 });
        resultPayload = {
          ok: true,
          query: q,
          count: hits.length,
          matches: hits.map((m) => ({
            title: m.title,
            category: m.category,
            details: m.details,
            tier: m.tier || 'core',
            active: !m.invalidAt,
            validSince: m.validAt ? new Date(m.validAt).toISOString().slice(0, 10) : undefined,
          })),
        };
      } else if (name === 'dispatch_antigravity_mission') {
        const title = String(args.title || 'Antigravity Mission').trim().slice(0, 70);
        const mission = String(args.mission || '').trim();
        const workspaceDir = typeof args.workspaceDir === 'string' ? args.workspaceDir.trim() : undefined;
        const escalationMode = settings.autoEscalateAntigravity || 'ask';

        if (escalationMode === 'manual') {
          resultPayload = {
            ok: false,
            note: 'Auto-escalation to Antigravity is set to Manual Only in Settings. Ask the user if they want to run it as a background agent or enable Auto-Escalate.',
          };
        } else {
          const decision =
            escalationMode === 'auto'
              ? 'approve'
              : await this.requestUserApproval(`Antigravity Mission: ${title}\n${mission.slice(0, 220)}`, 'advanced');
          if (decision === 'cancel') {
            this.emit('chat', {
              role: 'system',
              text: `Cancelled Antigravity mission: ${title}`,
              source: 'Antigravity Mission',
            });
            resultPayload = { ok: false, cancelledByUser: true };
          } else {
            this.emit('chat', {
              role: 'system',
              text: `🚀 Dispatched Antigravity Mission "${title}" in the background — you can keep talking while it runs!`,
              source: 'Antigravity Mission',
            });
            // Run completely non-blocking in the background so voice stays 100% responsive!
            void (async () => {
              try {
                const agyRes = await handoffToAntigravity({
                  task: mission,
                  complexity: 'advanced',
                  command: settings.antigravityCommand || 'agy',
                  workspaceDir,
                  apiKey,
                });
                if (agyRes.status === 'completed') {
                  this.emit('chat', {
                    role: 'assistant',
                    text: agyRes.summary,
                    source: `Antigravity Mission (${agyRes.tierUsed})`,
                  });
                  this.emit('task-completed-offline', {
                    summary: `Mission "${title}" finished: ${agyRes.summary.slice(0, 180)}`,
                  });
                } else {
                  // No local agy CLI / SDK found -> seamlessly execute via Mr. Handy's persistent Background Builder!
                  const rec = this.agentManager.create({
                    title,
                    prompt: mission,
                    kind: 'builder',
                  });
                  this.emit('chat', {
                    role: 'system',
                    text: `Spawned persistent Background Builder "${rec.title}" (tip: install agy CLI or google-antigravity SDK for full multi-file repo editing).`,
                    source: 'Antigravity Mission',
                  });
                }
              } catch (err) {
                this.emit('chat', {
                  role: 'system',
                  text: `Mission "${title}" error: ${String((err as Error)?.message || err)}`,
                  source: 'Antigravity Mission',
                });
              }
            })();
            resultPayload = {
              ok: true,
              dispatched: true,
              title,
              note: 'Mission is running in the background. Tell the user briefly that your engineering crew is on it and you will announce when finished.',
            };
          }
        }
      } else if (name === 'list_background_agents') {
        const list = this.agentManager.list().slice(0, 12).map((a) => ({
          id: a.id,
          title: a.title,
          kind: a.kind,
          status: a.status,
          runCount: a.runCount,
          lastSummary: a.lastSummary?.slice(0, 220),
        }));
        resultPayload = { ok: true, count: list.length, agents: list };
      } else if (name === 'system_quick_action') {
        const action = String(args.action || '') as QuickActionKind;
        const value = args.value !== undefined ? String(args.value) : undefined;
        const quickRes = await runQuickSystemAction(action, value);
        this.emit('status', quickRes.message);
        this.emit('chat', {
          role: 'assistant',
          text: quickRes.message,
          source: 'Quick Action (<150ms)',
        });
        resultPayload = {
          ok: quickRes.ok,
          message: quickRes.message,
          vitals: quickRes.vitals,
          ...(action === 'play_music' && quickRes.ok
            ? { note: 'Playback has started. Do NOT repeat your earlier confirmation.' }
            : {}),
        };
      } else if (
        name === 'show_recipe' ||
        name === 'show_checklist' ||
        name === 'show_comparison' ||
        name === 'show_chart' ||
        name === 'show_code' ||
        name === 'show_card'
      ) {
        const esc = (s: unknown) =>
          String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        const title = String(args.title || 'Info');
        let html = '';
        let plainSummary = title;

        if (name === 'show_recipe') {
          const metaParts: string[] = [];
          if (args.prepTime) metaParts.push(`⏱ ${esc(args.prepTime)}`);
          if (args.servings) metaParts.push(`🍽 ${esc(args.servings)}`);
          const ings = Array.isArray(args.ingredients) ? args.ingredients : [];
          const steps = Array.isArray(args.steps) ? args.steps : [];
          html =
            (metaParts.length ? `<p style="opacity:.8;margin:0 0 8px">${metaParts.join(' • ')}</p>` : '') +
            `<h4>Ingredients</h4><ul>${ings.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` +
            `<h4>Steps</h4><ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;
          plainSummary = `${title} (${ings.length} ingredients, ${steps.length} steps)`;
        } else if (name === 'show_checklist') {
          const items = Array.isArray(args.items) ? args.items : [];
          html =
            `<ol>${items.map((it) => `<li>${esc(it)}</li>`).join('')}</ol>` +
            (args.note ? `<p style="opacity:.85;margin-top:8px">${esc(args.note)}</p>` : '');
          plainSummary = `${title} (${items.length} items)`;
        } else if (name === 'show_comparison') {
          const cols = Array.isArray(args.columns) ? args.columns : [];
          const rows = Array.isArray(args.rows) ? args.rows : [];
          const th = cols.map((c) => `<th>${esc(c)}</th>`).join('');
          const trs = rows
            .map((r) => {
              const cells = String(r)
                .split('|')
                .map((c) => `<td>${esc(c.trim())}</td>`)
                .join('');
              return `<tr>${cells}</tr>`;
            })
            .join('');
          html = `<div class="md-table-wrap"><table class="md-table"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`;
          plainSummary = `${title} (${rows.length} rows)`;
        } else if (name === 'show_chart') {
          const labels = Array.isArray(args.labels) ? args.labels.map(String) : [];
          const values = Array.isArray(args.values) ? args.values.map((v) => Number(v) || 0) : [];
          const unit = args.unit ? String(args.unit) : '';
          const count = Math.min(labels.length, values.length, 12);
          const maxVal = Math.max(0.0001, ...values.slice(0, count).map((v) => Math.abs(v)));
          const barRows: string[] = [];
          for (let i = 0; i < count; i++) {
            const pct = Math.max(4, Math.min(100, Math.round((Math.abs(values[i]) / maxVal) * 100)));
            const valLabel = `${values[i]}${unit ? (unit.startsWith('%') ? unit : ` ${unit}`) : ''}`;
            barRows.push(
              `<div style="margin-bottom:9px">` +
                `<div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px">` +
                `<span style="font-weight:600">${esc(labels[i])}</span>` +
                `<span style="opacity:.85">${esc(valLabel)}</span>` +
                `</div>` +
                `<div style="height:10px;border-radius:999px;background:rgba(255,255,255,0.1);overflow:hidden">` +
                `<div style="width:${pct}%;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--accent,#38bdf8),var(--accent2,#818cf8))"></div>` +
                `</div></div>`
            );
          }
          html =
            `<div style="padding:4px 2px">${barRows.join('')}</div>` +
            (args.note ? `<p style="opacity:.8;font-size:12px;margin-top:8px">${esc(args.note)}</p>` : '');
          plainSummary = `${title} (${count} data points)`;
        } else if (name === 'show_code') {
          const lang = args.language ? `<div style="font-size:11px;opacity:.7;margin-bottom:4px">${esc(args.language)}</div>` : '';
          html =
            `${lang}<pre class="md-pre"><code>${esc(args.code)}</code></pre>` +
            (args.note ? `<p style="opacity:.85;margin-top:8px">${esc(args.note)}</p>` : '');
          plainSummary = `${title}${args.language ? ` (${args.language})` : ''}`;
        } else {
          const bullets = Array.isArray(args.bullets) ? args.bullets : [];
          html =
            `<p>${esc(args.summary)}</p>` +
            (bullets.length ? `<ul>${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
          plainSummary = `${title}: ${String(args.summary || '').slice(0, 140)}`;
        }

        const payload: VisualCardPayload = {
          kind: 'html',
          title,
          html,
          durationSec: settings.mediaAutoCollapseSec,
        };
        this.emit('visual', payload);
        this.emit('chat', {
          role: 'assistant',
          text: plainSummary,
          source: 'Visual Card',
          visualPayload: payload,
        });
        resultPayload = { ok: true, displayed: true };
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
          visualPayload: payload,
        });
        resultPayload = { ok: true, displayed: true };
      } else if (name === 'manage_timer') {
        const op = String(args.operation || 'list');
        if (op === 'add') {
          const sec = Number(args.durationSeconds || 0);
          if (!Number.isFinite(sec) || sec < 5) {
            resultPayload = { ok: false, error: 'Please specify a timer duration of at least 5 seconds.' };
          } else {
            const added = this.timerManager.add(sec, args.label ? String(args.label) : undefined);
            this.emit('chat', {
              role: 'assistant',
              text: `Started a ${formatDurationHuman(added.durationSec)} "${added.label}" timer.`,
              source: 'Instant Timer ($0)',
            });
            resultPayload = { ok: true, id: added.id, label: added.label, durationSec: added.durationSec };
          }
        } else if (op === 'cancel') {
          const target = args.label ? String(args.label).trim() : '';
          const res = this.timerManager.cancel(target);
          resultPayload = res.ambiguous
            ? {
                ok: false,
                ambiguous: true,
                activeLabels: res.activeLabels,
                message: `Multiple active timers (${(res.activeLabels || []).join(', ')}) — ask which one to cancel, or pass label="all".`,
              }
            : { ok: res.removed > 0, removed: res.removed, label: res.label };
        } else {
          const active = this.timerManager.list();
          resultPayload = {
            ok: true,
            count: active.length,
            timers: active.map((t) => ({
              label: t.label,
              remaining: formatDurationHuman(t.remainingSec),
            })),
          };
        }
      } else if (name === 'run_voice_routine') {
        const trig = String(args.nameOrTrigger || '').trim();
        const res = await tryInstantFastPath(
          trig,
          this.memoryStore.getProfile(),
          (patch) => this.memoryStore.updateProfile(patch),
          { timerManager: this.timerManager, routines: settings.voiceRoutines }
        );
        if (res.handled && res.text) {
          this.emit('chat', {
            role: 'assistant',
            text: res.text,
            source: res.source || 'Voice Routine ($0)',
          });
          resultPayload = { ok: true, summary: res.text };
        } else {
          resultPayload = {
            ok: false,
            error: `No routine matched "${trig}". Available routines: ${(settings.voiceRoutines || []).map((r) => r.name).join(', ') || 'none'}.`,
          };
        }
      } else if (name === 'invoke_mcp_hub_tool' || this.mcpHub.hasTool(name)) {
        let resolvedName = name;
        let resolvedArgs = args || {};
        if (name === 'invoke_mcp_hub_tool') {
          const reqName = String(args?.tool_name || '').trim();
          const allTools = this.mcpHub.listTools();
          const found =
            this.mcpHub.getTool(reqName) ||
            allTools.find((t) => t.name === reqName || t.name.toLowerCase() === reqName.toLowerCase());
          if (!found) {
            resultPayload = {
              ok: false,
              error: `MCP tool "${reqName}" not found. Connected tools: ${allTools.slice(0, 24).map((t) => t.name).join(', ')}`,
            };
          } else {
            resolvedName = found.qualifiedName;
            try {
              const rawJson = String(args?.arguments_json || '{}').trim();
              resolvedArgs = rawJson ? JSON.parse(rawJson) : {};
            } catch {
              resolvedArgs = {};
            }
          }
        }
        if (resultPayload.ok !== false && this.mcpHub.hasTool(resolvedName)) {
          const toolDef = this.mcpHub.getTool(resolvedName);
          const label = toolDef ? `${toolDef.serverName} → ${toolDef.name}` : resolvedName;
          if (toolDef?.requiresConfirmation && this.settingsStore.getRaw().antigravityApproval === 'ask') {
            const summaryTask = `Allow ${label} with ${JSON.stringify(resolvedArgs || {}).slice(0, 180)}?`;
            const decision = await this.requestUserApproval(summaryTask, 'fast');
            if (decision === 'cancel') {
              this.emit('chat', {
                role: 'system',
                text: `Cancelled MCP action: ${label}`,
                source: 'Safety Gate',
              });
              resultPayload = { ok: false, cancelledByUser: true, note: 'User declined this action.' };
            }
          }
          if (!resultPayload.cancelledByUser) {
            this.emit('status', `Running ${label}…`);
            const mcpRes = await this.mcpHub.callTool(resolvedName, resolvedArgs);
            const firstImg = mcpRes.images?.[0];
            const imageDataUrl = firstImg ? `data:${firstImg.mimeType};base64,${firstImg.data}` : undefined;
            if (firstImg && imageDataUrl) {
              this.emit('visual', {
                kind: 'image',
                title: label,
                caption: mcpRes.output.slice(0, 180),
                src: imageDataUrl,
                durationSec: settings.mediaAutoCollapseSec,
              } as VisualCardPayload);
              // Stream image directly into active Gemini Live session so Mr. Handy can inspect the result!
              if (this.session && this.connected) {
                try {
                  this.session.sendRealtimeInput({
                    video: { data: firstImg.data, mimeType: firstImg.mimeType },
                  });
                } catch {
                  // ignore
                }
              }
            }
            this.emit('chat', {
              role: 'system',
              text: `${label}: ${mcpRes.output.slice(0, 260)}`,
              source: toolDef?.serverName || 'MCP Hub',
              imageDataUrl,
            });
            resultPayload = {
              ok: mcpRes.ok,
              output: mcpRes.output,
              imageAttached: Boolean(firstImg),
            };
          }
        }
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
