<p align="center">
  <img src="build/icon.png" alt="Mr. Handy" width="144" />
</p>

<h1 align="center">Mr. Handy</h1>

<p align="center">
  <strong>Your private, voice-first AI desktop &amp; mobile butler for Windows and Android.</strong><br/>
  A witty, floating 3-armed British robot that actually operates your PC, controls your phone, plays music across your rooms, remembers your preferences, and dispatches background engineering crews—powered by your own API keys or 100% free local AI.
</p>

<p align="center">
  <a href="https://github.com/FriedSushi87/mr-handy/releases"><img src="https://img.shields.io/github/downloads/FriedSushi87/mr-handy/total?style=flat-square&color=3be8b0" alt="GitHub Downloads" /></a>
  <a href="https://github.com/FriedSushi87/mr-handy/releases/latest"><img src="https://img.shields.io/github/v/release/FriedSushi87/mr-handy?include_prereleases&style=flat-square&color=4fa8ff" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-0ea5e9?style=flat-square" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/Android-8.0%2B%20Native-34d399?style=flat-square" alt="Android 8.0+" />
  <img src="https://img.shields.io/badge/BYOK%20%26%20Offline-Zero%20Telemetry-f59e0b?style=flat-square" alt="BYOK and Offline Ready" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a855f7?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://github.com/FriedSushi87/mr-handy/releases"><strong>Download Latest Release (Windows + Android)</strong></a> ·
  <a href="#what-you-can-say">What You Can Say</a> ·
  <a href="#core-capabilities">Core Capabilities</a> ·
  <a href="#architecture-at-a-glance">Architecture</a> ·
  <a href="#build-from-source">Build From Source</a>
</p>

---

## Why Mr. Handy?

Most AI assistants are trapped inside a browser tab—slow to answer, forgetful between sessions, blind to your apps, and locked behind a monthly subscription. **Mr. Handy lives right on your desktop and in your pocket**, combining real-time voice, screen vision, native OS control, and background agents into one cohesive, local-first companion:

| Pillar | What It Means For You |
| :--- | :--- |
| **Instant &amp; Free Everyday Control** | Common commands—timers, per-app volume, Spotify playback, 7-day weather, window snapping, system vitals—execute locally in **&lt;150ms at $0 API cost**. No waiting on a cloud LLM just to mute Discord. |
| **One Butler Across PC &amp; Phone** | Seamless Windows 10/11 desktop app + native Kotlin/Jetpack Compose Android companion. Silence a noisy PC app from across the room, share files bidirectionally, or run standalone on Android when your PC is asleep. |
| **Zero Lock-In (BYOK or 100% Offline)** | Mix **Gemini 4 Live** (real-time bidirectional voice + vision), **300+ OpenRouter / OpenAI models**, and **$0 Local AI** (LM Studio Qwen + offline Piper &amp; Kokoro-82M neural speech). Your keys never leave your hardware-encrypted vault. |
| **Acts Instead of Just Chatting** | Direct **MCP App Hub** for creative &amp; productivity suites (ArtCraft, Blender, Figma, Canva, GitHub, Home Assistant, Vercel Agent Desktop), native Windows UI Automation, and **Auto-Escalating Background Missions** that build and verify real projects while you keep talking. |

---

## What You Can Say

Just hold your Push-to-Talk hotkey (or enable Hands-Free / local `"Hey Handy"` wake word) and talk naturally:

| You Say | What Mr. Handy Does |
| :--- | :--- |
| *"Play Ott"* or *"Play Audioslave on Kitchen Alexa"* | Searches Spotify natively and starts exact artist/track playback instantly—on your PC, phone, or any Spotify Connect speaker in your home. |
| *"Will it rain tomorrow for a bike ride?"* | Pulls a live 7-day + hourly Open-Meteo forecast (`$0`, `&lt;350ms`), prints the full chart in chat, and speaks a crisp outdoor summary (temp range, sky, wind, and rain chance). |
| *"Mute Discord on my PC"* | Silences Discord strictly in Windows audio (or pauses PC notification sounds) while keeping your phone notifications untouched. |
| *"Set a 12-minute pizza timer"* / *"Add 5 minutes"* | Starts a floating live countdown pill with snooze, extend, and voice announcement—zero AI latency. |
| *"Look at my screen and point to the export button"* | Captures your active display and paints a glowing, click-through screen highlight directly over the target control. |
| *"Blur the top layer in PhotoCraft"* | Invokes native MCP tools directly—or offers a 1-click **"Set Up For Me"** flow if that app's MCP bridge isn't connected yet. |
| *"Build a workout tracker dashboard and run the tests"* | Auto-escalates the multi-file job to a background engineering crew while staying 100% free to keep chatting with you, then announces when it's ready. |

---

## Core Capabilities

### 1. Unobtrusive Floating Presence &amp; Real-Time Voice
- **Smart Proximity Desktop Orb (Windows):** A sleek 3-armed animated robot with cursor-tracking eyes and thruster embers that stays completely **click-through and scroll-through** over transparent space—your cursor never fights the window, and the compact control bar glides in only when you reach for it.
- **Floating Android Micro-Robot:** Draggable overlay that works over any app—single-tap to expand chat, double-tap or hold for instant voice listening, tap outside to minimize, swipe up to tuck into the notification bar, or trigger via Android **System Assist**.
- **Low-Latency Streaming Voice &amp; Offline Neural TTS:** Real-time **Gemini 4 Live** voice with barge-in interruption, live SSE token streaming for Gemini/OpenRouter, and sentence-by-sentence offline **Piper** &amp; **Kokoro-82M** British neural speech on both Windows and Android.
- **Spoken Summary + Readable Detail Parity:** Long forecasts, comparisons, and lists render cleanly in Markdown on screen while voice delivers a concise, natural spoken summary.

### 2. Intelligent 7-Role Routing &amp; Speed Engine
- **&lt;2ms Self-Tuning Local Intent Classifier:** Routes every prompt across **7 specialized roles** (*Fast*, *Balanced*, *Deep*, *Desktop/MCP*, *Vision*, *Web Search*, *Image Gen*) with zero API overhead—and learns from your preferences whenever you click **⚡ Retry Smarter** or **⚡ Answer Now**.
- **Simple Mode Presets + Full Power When Wanted:** Pick one clean preset (**Auto Smart**, **Fastest &amp; Budget**, or **Max Quality**) or expand the 7-role Advanced overrides with live-fetched OpenRouter capability &amp; pricing badges (`[Free/$] • Stream • Tools • Vision • Think • Image`).
- **Smart Middle Tier (`Gemini 4 Hydrogen` / `Balanced`):** Stats, charts, HTML widgets, research, and everyday coding run on fast, affordable balanced models instead of burning slow frontier reasoning models unnecessarily.
- **⚡ Answer Now (Faster):** Don't want to wait on a deep thinker? Tap **⚡ Answer Now** mid-flight on PC or Android to cancel immediately and get an instant answer from the next faster tier.

### 3. Universal MCP App Hub &amp; Safe Desktop Control
- **16+ Built-In App Presets with Auto-Detection:** 1-click setup for **Spotify Native CLI**, **ArtCraft Suite** (*PhotoCraft*, *VectorCraft*, *ArtCraft Studio*), **Blender 3D**, **Figma**, **Canva**, **GIMP / Inkscape / Krita**, **Adobe Photoshop**, **FFmpeg**, **Vercel `agent-desktop` &amp; `agent-browser`**, **Playwright**, **GitHub**, **Obsidian / Local Folder**, and **Home Assistant**—supporting both local Stdio and Streamable HTTP/SSE transports with encrypted secrets.
- **AI-Guided "✨ Set Up For Me" &amp; Proactive Offers:** Ask Mr. Handy to work inside an unconnected MCP-capable app and he'll offer to configure it for you—even handing off to Desktop Control to flip in-app switches or walk through dashboards (pausing cleanly for login/2FA).
- **Direct Live UI Actions + Safety Guardrails:** Fast `quick_click_text`, `quick_type`, `quick_hotkey`, and `quick_scroll` tools inside Gemini Live, speculative HWND-cached Windows UI Automation pre-scans, an automatic **3-step Loop Detector**, physical mouse-grab instant pause, and label-aware confirmation before clicking consequential buttons (`Delete`, `Buy`, `Place Order`, `Checkout`, `Send`, `Uninstall`).

### 4. Next-Gen Local Persistent Memory
Modeled on modern multi-tier memory systems (**Letta + Mem0 + Graphiti**)—built in pure TypeScript with zero Docker or external databases:
- **Core vs. Archival Split:** Keeps your active profile, preferences, and current projects ultra-lean in the live prompt while indexing long-term notes in a built-in **SQLite FTS5** archival store searchable on demand via `search_memory`.
- **Silent Idle Background Extraction:** After conversations go quiet, a lightweight background pass (`$0` local Qwen or Gemini Flash-Lite) reconciles durable facts (`ADD / UPDATE / DELETE / NOOP`) into your approval queue with zero voice latency.
- **Temporal History (`validAt` / `invalidAt`):** When your setup or preferences change, old facts are cleanly superseded instead of creating contradictions—while preserving history and mirroring everything to a human-readable `memory.md` synced across PC and Android.

### 5. The Workshop, Background Agents &amp; Auto-Escalating Missions
- **The Workshop (`🛠 Workshop`):** Infinite pan-and-zoom visual canvas with named project boards, pinned charts/code/comparisons, and standalone HTML export.
- **Persistent Background Workers:** Spawn parallel **Researchers**, **Builders**, **Scheduled Watchers** (diff-aware alerts), and **Reminders** that survive restarts and speak when done.
- **Auto-Escalating Antigravity Missions:** Automatically recognizes high-scope multi-file software builds and deep parallel investigations (no magic keywords required), dispatching non-blocking missions via **Antigravity (`agy` CLI / Python SDK)** or Mr. Handy's persistent Builder crew—with a simple **Ask First / Auto / Manual** policy switch.

### 6. Native Android Companion &amp; Cross-Device Bridge
- **34 Standalone On-Device Tools:** Works completely independently when your PC is off—Android 11+ Accessibility screen vision, native alarms/timers/calendar, contacts/SMS/GPS, media control, batch UI macros, live web search, and standalone remote HTTP MCP.
- **Effortless PC Pairing &amp; Dual-Route Auto-Switching:** Pair via QR code or 6-digit code; automatically prefers direct Home Wi-Fi LAN for near-zero latency and seamlessly falls back to an authenticated HTTPS Cloudflare Tunnel away from home.
- **Unified Ecosystem:** Synchronizes chat history, memory, profile defaults, and voice routines; transfers files in both directions; streams Spotify Connect to your phone via your PC; and provides **1-tap Undo** + expandable copyable execution traces in the Activity tab.

---

## Architecture at a Glance

```mermaid
flowchart LR
  User["Voice / Text / Screen\n(Windows Orb or Android Companion)"] --> Fast["Instant Fast-Path (<150ms, $0)\nTimers • Audio Mixer • Spotify CLI\n7-Day Weather • Routines"]
  Fast -- "Not a quick command" --> Cls["<2ms Self-Tuning Local Classifier\n7 Roles + Scope Escalation"]
  Cls --> Live["Gemini 4 Live\nReal-Time Voice + Vision\n+ Fast UI Tools"]
  Cls --> Cloud["Tiered Cloud / External\nHydrogen (Balanced) • Carbon (Deep)\nOpenRouter 300+ Models"]
  Cls --> Local["$0 Offline Engine\nLM Studio Qwen + Piper/Kokoro TTS"]
  Live --> Tools["Action Layer\nMCP App Hub (16+ Apps)\nWindows UIA / agent-desktop\nAndroid 34-Tool Executor"]
  Cloud --> Tools
  Cls -- "Multi-file build / deep mission" --> Agy["Background Crew\nAntigravity (agy / SDK)\n+ Persistent Agents + Workshop"]
  Live -. "Idle 25s" .-> Mem["Local SQLite FTS5 Memory\nCore + Archival + Temporal History\n+ memory.md + Android Sync"]
```

---

## Downloads &amp; Quick Start

Grab the latest pre-built binaries from the [**Releases Page**](https://github.com/FriedSushi87/mr-handy/releases):

| Platform | Package | Notes |
| :--- | :--- | :--- |
| **Windows 10/11 (x64)** | `Mr. Handy Setup 0.9.x.exe` | Full installer with Desktop &amp; Start Menu shortcuts + in-app auto-updater |
| **Windows 10/11 (x64)** | `Mr. Handy 0.9.x.exe` | Standalone portable executable—zero installation needed |
| **Android 8.0+ (arm64)** | `mr-handy-android-v0.9.x-arm64.apk` | Native Kotlin / Jetpack Compose companion with SHA-256 verified updates |
| **Checksums** | `SHA256SUMS.txt` | SHA-256 hashes for verifying every binary |

### Get Running in 60 Seconds
1. **Launch Mr. Handy on Windows** and paste your **Gemini Studio** key, **OpenRouter** key, or point to **LM Studio** for `$0` offline mode.
2. **Optional — Pair Your Android Phone:** Open **Settings → Companion Bridge** on PC, scan the QR code from the Android app, and your keys (encrypted), memories, chat history, and PC controls link automatically.
3. **Optional — Connect Your Favorite Apps:** Open **Settings → Connections → MCP App Hub** and click **✨ Set Up For Me** on any detected app (PhotoCraft, Blender, Figma, Home Assistant, Vercel Agent Desktop, and more).

---

## Privacy &amp; Security

- **Zero Telemetry &amp; Zero Bundled Keys:** You own your models, your data, and your costs.
- **Hardware-Backed Secret Storage:** API keys, MCP bearer tokens, and Companion Bridge credentials are encrypted at rest via **Windows DPAPI (`safeStorage`)** on PC and **Android Keystore (AES-256-GCM)** on mobile.
- **Human-in-the-Loop Guardrails:** Consequential UI clicks (`Delete`, `Buy`, `Send`, `Submit`), file deletions, memory updates, and high-scope autonomous missions support explicit approval prompts, instant mouse-grab pause, and 1-tap Undo.

---

## Build From Source

### Windows Desktop (Node.js 20+)
```powershell
git clone https://github.com/FriedSushi87/mr-handy.git
cd mr-handy
npm install
npm test         # Compiles TypeScript and runs all 36 automated tests across 6 suites
npm start        # Launch Electron in dev mode
npm run dist     # Package NSIS Installer + Portable .exe into release/
```

### Android Companion (JDK 17 + Android SDK)
```powershell
cd android-companion
.\gradlew.bat testDebugUnitTest assembleDebug lintDebug --no-daemon
```

---

## License

MIT — see [LICENSE](LICENSE).
