# Mr. Handy — Developer & Agent Handoff Document

> **Purpose:** Drop this file into a fresh conversation so any developer or AI agent has complete context on architecture, file locations, workflows, user preferences/constraints, completed features (through `v0.8.0-alpha.1`), and the roadmap of discussed future upgrades.

---

## 1. Project Overview
- **App Name:** **Mr. Handy** (`mr-handy-assistant`)
- **Concept:** Open-source, Skydive-inspired floating 3-armed British gentleman robot butler AI desktop co-pilot for **Windows 10/11 (x64)**.
- **Repository:** `https://github.com/FriedSushi87/mr-handy`
- **Local Project Path:** `C:\Users\corey\.gemini\antigravity\scratch\aura-assistant`
- **Current Release:** `v0.8.0-alpha.1` (prerelease on GitHub; previous tags: `v0.5.0-alpha.1`, `v0.6.0-alpha.1`, `v0.7.0-alpha.1`)
- **Stack:** Electron 35 + TypeScript (main/preload) + Vanilla HTML/CSS/Canvas JS (renderer) + `@google/genai` + `ws` + optional local Python tools via `uv` (`faster-whisper`, `edge-tts`, `windows-mcp`).

---

## 2. Critical Rules, Constraints & Local Dev Environment
1. **EXPLICIT APPROVAL BEFORE PACKAGING OR PUBLISHING:**
   - **NEVER** run `npm.cmd run dist`, bump release tags, or publish a GitHub Release without **explicit approval from the user**!
   - Always batch fixes/features and launch in **dev mode** first so the user can test live.
2. **BYOK Privacy:** Never bundle, log, or commit any API keys. Keys live only in user `%APPDATA%\mr-handy-assistant\mr-handy-settings.json` encrypted via Electron `safeStorage` (Windows DPAPI).
3. **Windows PowerShell 5.1 Build & Run Commands:**
   - Use **`npm.cmd`** (NOT `npm` — PowerShell execution policy blocks `npm.ps1`).
   - **Compile TypeScript (sandboxed):**
     ```powershell
     cd C:\Users\corey\.gemini\antigravity\scratch\aura-assistant
     npm.cmd run build
     node --check renderer\app.js; node --check renderer\audioEngine.js; node --check renderer\orb.js; node --check renderer\warroom.js
     ```
   - **Launch Dev Build (unsandboxed daemon):**
     ```powershell
     cd C:\Users\corey\.gemini\antigravity\scratch\aura-assistant
     node node_modules\electron\cli.js .
     ```
   - **Build Windows NSIS Installer + Portable `.exe` (unsandboxed, requires explicit user approval):**
     ```powershell
     cd C:\Users\corey\.gemini\antigravity\scratch\aura-assistant
     npm.cmd run dist
     ```
     Outputs to `release\Mr. Handy Setup <ver>.exe` and `release\Mr. Handy <ver>.exe`.
   - **Publish GitHub Release (unsandboxed, requires explicit user approval):**
     - `git push origin main; git push origin v<ver> --force`
     - `gh release create v<ver> "release\Mr. Handy Setup <ver>.exe" "release\Mr. Handy <ver>.exe" --title "Mr. Handy v<ver>" --notes-file ... --prerelease`
     - Note: On this machine, `git config http.sslVerify false` and `gh auth setup-git` were previously configured for GitHub pushes.
4. **Runtime Data Paths (User Machine):**
   - Settings: `%APPDATA%\mr-handy-assistant\mr-handy-settings.json`
   - Chat History: `%APPDATA%\mr-handy-assistant\mr-handy-history.json`
   - Activity / Debug Logs: `%APPDATA%\mr-handy-assistant\mr-handy-activity-log.json`
   - Persistent Memory & Profile: `%APPDATA%\mr-handy-assistant\memory\` (`profile.json`, `memories.json`, `memory.md`)
   - Background Agents: `%APPDATA%\mr-handy-assistant\mr-handy-agents.json`
   - Workshop Boards: `%APPDATA%\mr-handy-assistant\warroom.json`
   - Generated Images: `~\Pictures\MrHandy\`
   - Builder Artifacts: `~\Documents\MrHandy-Builds\`

---

## 3. Codebase Map

### Main Process (`electron/`)
- `electron/main.ts` — App lifecycle, transparent always-on-top window management (`orb` / `media` / `panel` / `wizard`), system tray, native right-click Cut/Copy/Paste context menu (`web-contents-created`), all IPC handlers, External/Local routing, automatic credit failover, startup update check.
- `electron/preload.ts` — Secure `contextBridge` (`window.aura`) exposing typed IPC methods and event listeners.

### Core Services (`electron/services/`)
| File | Responsibility |
|---|---|
| `activityLog.ts` | Persistent 600-entry ring-buffer logger (`mr-handy-activity-log.json`) for errors, disconnects, voice, actions, and AI messages; live-streams to **Settings → Logs & Debug**. |
| `backgroundAgents.ts` | Persistent Talker/Builder background workers (`research`, `builder`, `watcher`, `reminder`), OpenRouter + Local Qwen4 + Gemini routing, `inFlight` lock, paused/deleted post-await guards, reminder `remainingMs` resume. |
| `desktopAgent.ts` | Direct `windows-mcp.exe` Stdio JSON-RPC client (`UIA_Scan`, `BatchActions`, 140px mouse-grab abort, double-Esc kill switch, live voice steering) powered by **Gemini 4 Neon** (`runDirectDesktopAgent`) OR **OpenRouter / OpenAI** (`runExternalDesktopAgent`). |
| `geminiLiveManager.ts` | Bidirectional Gemini 4 Live WebSocket voice session, 12-pattern request router prompt, Location & Music pre-flight checks, Nano Banana 2.1/3 (`highPrecision`) image gen, stale transcript cleanup on interrupt. |
| `globalPtt.ts` | Global Windows low-level keyboard hook for Hold-to-Talk (`Ctrl+Space` or custom hotkey) + double-`Esc` emergency stop. |
| `mediaAndSearch.ts` | Open-Meteo `<350ms` `$0` weather (`fetchInstantWeather`), Slickdeals + Gemini/DuckDuckGo web search (15s cap), Nano Banana + OpenRouter/OpenAI image generation (`generateCustomImage` / `generateImageViaExternal`), Deep Thinker (`askDeepThinker`). |
| `memoryStore.ts` | File-backed Persistent Memory (`profile.json` + `memories.json` + `memory.md`), `User Profile & Defaults` auto-hydration, explicit vs. `PENDING` suggested approval guardrail, unambiguous deletion, budget-aware `buildCompactInjection`. |
| `neuralTts.ts` | Pre-warmed `$0` Microsoft Edge Neural TTS worker (`uv` + `edge-tts>=7.3`, default `en-GB-RyanNeural` British butler + 5 other presets) with automatic offline Windows SAPI fallback. |
| `offlineSpeech.ts` | Pre-warmed 100% local Neural Whisper STT (`uv` + `faster-whisper` `base.en` int8 CPU, reads WAV via stdlib `wave`+`numpy` to bypass PyAV bug) + WAV lead/trail silence padding + instant Windows SAPI fallback. |
| `overlayManager.ts` | Click-through transparent fullscreen screen-annotation window for Skydive-style glowing boxes/rings (`overlay.html`). |
| `quickActions.ts` | Universal `<300ms` `$0` deterministic command fast-path (`tryInstantFastPath`): Spotify Desktop auto-URI (Wikidata P1902/P2207 + iTunes) & UIA Play click, YouTube/Apple/Amazon music, `<200ms` `now_playing`, `<350ms` weather, timers, custom voice routines, app launcher, volume/media/window/clock/vitals, deterministic music/location follow-ups. |
| `router.ts` | Screen capture + Smart Eye Dirty-Rect diff, active window title, DuckDuckGo & Slickdeals RSS scrapers, LM Studio (`queryLocalLmStudio` with `enable_thinking: false`), OpenRouter/OpenAI 300+ model fetcher with capability/cost scoring (`👁`, `🔧`, `🧠`, `FREE`), AI Model Recommender (`aiRecommendExternalModels`), Dual-Tier Fast vs. Smart routing (`selectExternalModelForPrompt`), `queryExternalMainAgent` with tool-use retry & anti-hallucination guardrail. |
| `scanner.ts` | Detects LM Studio (running models & install path), Ollama, `windows-mcp`, Handy (`winget`), and one-click installers. |
| `screenAnnotator.ts` | Vision prompt helper that locates UI elements for glowing click-through screen highlights. |
| `settingsStore.ts` | Persisted app settings + DPAPI encrypted API keys + chat history + `voiceRoutines` + update preferences. |
| `skillLoader.ts` | Loads relevant desktop micro-skills into the Windows-MCP agent prompt. |
| `timerManager.ts` | Multi-timer & countdown alarm engine (`<5ms`, `$0`) emitting 1s live updates & completion alarms. |
| `uiaEngine.ts` | Fast persistent PowerShell UIAutomation + Win32 input helper for `desktopAgent.ts`. |
| `updater.ts` | GitHub Releases checker + verified in-app `.exe` downloader (PE `MZ` header + size check + progress events) + silent NSIS `/S` in-place upgrade & auto-relaunch. |
| `wakeWord.ts` | 100% local `$0` Windows `System.Speech` wake word (`"Hey Handy"`) with calibrated background `DictationGrammar` (`'noise'`) TV rejection, exact wake-phrase rescue, and configurable Strictness slider. |
| `warRoomManager.ts` | Local HTTP API (`127.0.0.1:17890`) & persistent storage for **The Workshop** infinite pan-and-zoom visual canvas (named project boards, drag/resize, inline edit, HTML export, builds folder). |

### Renderer (`renderer/`)
- `renderer/index.html` — Floating orb stage (with status pill, agent ticker, live timer chip), resizable Visual pop-card, Chat/Visuals/Agents panel (with in-app update banner & metrics strip), and 6-tab Settings Wizard (**Connections & API**, **Voice, Mic & Persona**, **Memory**, **Appearance, Paths & AI**, **Logs & Debug**, **How to Use Guide**).
- `renderer/app.js` — All UI state, 3-way mode cycling (`Online` / `External` / `Local`), automatic Gemini→OpenRouter/Local failover, PTT & AUTO voice engine, wake-word auto-sleep (immediately after music, 9s follow-up window), OpenRouter live model browser + `✨ AI Recommend`, Voice Routines editor, Logs & Debug live viewer, 1-click Auto-Updater UI.
- `renderer/audioEngine.js` — 16kHz PCM capture, 450ms pre-roll ring buffer (eliminates clipped opening words), 24kHz PCM Gemini playback, WebAudio MP3 playback for Neural TTS with 60fps waveform analyser, and SAPI fallback.
- `renderer/orb.js` — 60fps Canvas animated 3-armed floating British robot butler (plus Glass Orb style), orbiting background worker drones, fun right-click emotes.
- `renderer/styles.css` — Themes (`slate`, `nebula`, `emerald`, `solar`, `crimson`), clamped 2-line orb status pill, update banner, timer chip, logs viewer, routines editor.
- `renderer/warroom.html` & `renderer/warroom.js` — Standalone **The Workshop** infinite canvas window (pan/zoom, drag/resize cards, inline edit, `+ Note`, `📁 Builds`, `📤 Export`).
- `renderer/overlay.html` — Fullscreen transparent click-through highlight overlay.

---

## 4. What Was Shipped Through `v0.8.0-alpha.1`
- **v0.6.0-alpha.1:** The Workshop infinite visual board, Talker/Builder background agents with orbiting drones, Persistent Memory with approval guardrail, Skydive screen highlights, Windows-MCP Turbo desktop control.
- **v0.7.0-alpha.1:**
  - AUTO mode mic mute fix (no speech cutoff / live disconnect).
  - 3-way mode cycling (`Online` / `External` / `Local`) + OpenRouter live priced model browser + Dual-Tier Fast vs. Smart auto-routing + automatic Gemini credit-depleted failover.
  - 100% Local Whisper STT (`faster-whisper`, PyAV bypassed via `wave`+`numpy`) + 450ms pre-roll ring buffer.
  - Natural `$0` British Neural TTS (`en-GB-RyanNeural` + 5 presets) via `uv` + `edge-tts>=7.3`.
  - Universal `<300ms` `$0` fast-path across all 3 modes (Spotify Desktop Wikidata URI + UIA Play click, `<200ms` Now Playing, `<350ms` Open-Meteo Weather, Slickdeals RSS, App Launcher, Window/Volume/Media controls).
  - TV-proof wake word (`"Hey Handy"`) + instant visual feedback + immediate mic auto-sleep after music & 9s follow-up window.
  - Consolidated `User Profile & Defaults` table, Workshop resize/inline-edit/`+ Note`/`Export`, clamped 2-line orb status pill, updated Guide & README.
- **v0.8.0-alpha.1 (Latest):**
  - **Settings → Logs & Debug tab:** Persistent 600-entry searchable/filterable activity, action, voice, message & error log with red badge, expandable raw details, `Copy All`, `Copy Errors`, and `Open File`.
  - **1-Click In-App Auto-Updater:** Verified background `.exe` download with live `%`/`MB` progress bar, Chat update banner, and silent NSIS `/S` in-place upgrade + auto-relaunch (`Auto-check` & `Auto-download` toggles).
  - **Native Right-Click Cut / Copy / Paste / Select All** across every text box, Chat, Logs, and The Workshop.
  - **OpenRouter Capability Badges (`👁`, `🔧`, `🧠`), Suitability Scoring & `✨ AI Recommend`** + 1-click Apply Fast/Free + Smart picks + expanded Deep Thinker options (`Auto Best Available` + Smart presets).
  - **Full External (OpenRouter) Feature Parity:** Live `$0` Web Search + Slickdeals, OpenRouter Image Generation fallback, and OpenRouter-driven Direct Windows-MCP PC Control (with automatic failover from Gemini Neon).
  - **Instant Timers & Countdown Alarms (`<10ms`, `$0`)** with live ticking chip on Mr. Handy + voice alarm.
  - **Custom Voice Routines / Macros (`⚡ Routines`)** editable in Settings (pre-seeded with Gaming Mode, Morning Brief, Focus Mode) + 1-click Run + voice trigger.
  - **Smart Clipboard Transformer (`Rewrite & Copy Back`)** — fixes/rewrites clipboard text and writes the cleaned result straight back to Windows clipboard.
  - **9 Reliability Fixes (from cross-model code audit):** `backgroundAgents.ts` `slice(0,50)`, `inFlight` watcher overlap lock, post-`await` paused/deleted guards, auto-starting `builder` agents, External routing for background agents, reminder `remainingMs` resume; `memoryStore.ts` `continue` budget packing + unambiguous partial delete; `warRoomManager.ts` active + recently-updated 25-board retention.

---

## 5. Discussed Roadmap & Future Upgrades (Not Built Yet)
1. **100% Air-Gapped Offline Neural TTS (`Piper` / `Kokoro`):**
   - Optional 1-click download of a ~60 MB local British male neural voice (`en_GB-alan-medium` or Kokoro `bm_george`) so Mr. Handy still has a natural British voice even with Wi-Fi unplugged (eliminating the Windows SAPI David/Zira offline fallback).
2. **Optional Spotify Web API Integration (OAuth PKCE):**
   - Optional free Spotify Developer Client ID in Settings for instant `<200ms` *"Play my Liked Songs"*, *"Queue this song"*, *"Like/Heart this track"*, *"Shuffle on"*, and *"Play Discover Weekly"* without touching Spotify's window.
3. **Eliminate Windows SmartScreen Warning (Code Signing):**
   - **Option A ($0 Free for OSS):** Apply to **SignPath Foundation** + add GitHub Actions CI build/sign workflow.
   - **Option B (~$9.99/mo, Fastest):** **Microsoft Azure Trusted Signing** integrated with `electron-builder` (immediate SmartScreen trust).
4. **Delta Auto-Updates (`electron-updater` + `latest.yml` + `.blockmap`):**
   - Once code signing is added, optionally upgrade `updater.ts` from full `.exe` download to differential blockmap updates.
5. **Lightweight Local Model Recommendations / Auto-Selector for LM Studio:**
   - User noted `qwen/qwen4-35b-a3b` is slow for interactive local voice on limited VRAM; adding a fast-model preset helper in Settings (`Qwen3-4B`, `Qwen3-8B`, `Gemma-3-4B/12B`) or separate Local Fast vs. Local Heavy model slots would make Local mode snappy.
6. **Optional Additional Routine Triggers & System Actions:**
   - Support setting exact Windows volume % (`volume 40`), display brightness, monitor switching, or chained AI prompts inside Voice Routines.
