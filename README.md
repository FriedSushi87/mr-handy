<p align="center">
  <img src="build/icon.png" alt="Mr. Handy" width="140" />
</p>

<h1 align="center">Mr. Handy — Open-Source Skydive-Style AI Desktop Butler for Windows (Alpha v0.8)</h1>

<p align="center">
  <a href="https://github.com/FriedSushi87/mr-handy/releases"><img src="https://img.shields.io/github/downloads/FriedSushi87/mr-handy/total?style=flat-square&color=3be8b0" alt="GitHub Downloads" /></a>
  <a href="https://github.com/FriedSushi87/mr-handy/releases/latest"><img src="https://img.shields.io/github/v/release/FriedSushi87/mr-handy?include_prereleases&style=flat-square&color=4fa8ff" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0ea5e9?style=flat-square" alt="Windows 10/11" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a855f7?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  An open-source, <strong>Skydive-inspired</strong> voice, vision &amp; multi-agent desktop co-pilot for Windows—styled as a floating 3-armed British robot butler.<br/>
  Features <strong>The Workshop</strong> infinite visual canvas, <strong>Talker/Builder</strong> orbiting background workers, <strong>Persistent Memory with Approval Guardrail</strong>, <strong>glowing click-through screen highlights</strong>, <strong>&lt;350ms instant Weather / Music / PC quick actions</strong>, <strong>Gemini 4 Live + OpenRouter/OpenAI</strong>, and <strong>100% offline ($0) local Qwen4</strong>.
</p>

---

## Download (Windows 10/11 x64)

Grab the latest pre-built binaries from the [**Releases page**](https://github.com/FriedSushi87/mr-handy/releases):

- **`Mr. Handy Setup 0.8.0-alpha.1.exe`** — Standard Windows installer (Desktop &amp; Start Menu shortcuts + clean uninstaller + 1-click in-app auto-updates going forward).
- **`Mr. Handy 0.8.0-alpha.1.exe`** — Standalone portable executable (double-click to run, no installation required).

> **Windows SmartScreen Note:** Because this early alpha `.exe` is unsigned, Windows Defender SmartScreen will show *"Windows protected your PC"* on first launch. Click **More info → Run anyway** to start Mr. Handy.
>
> **BYOK Privacy:** Zero API keys or telemetry are bundled. Your API keys are encrypted locally via Windows DPAPI (`safeStorage`), or flip to **Local** mode for $0 offline use via LM Studio.

---

## Key Features

### Visual Stage, Persistent Memory & Background Agents
- **The Workshop (`🛠 Workshop`) Infinite Visual Stage + Named Project Boards:** API-driven (`127.0.0.1:17890`) pan-and-zoom workbench where you and Mr. Handy pin live interactive HTML widgets, comparison tables, research cards, and notes side-by-side. Supports **Named Project Boards** by voice (*"Open my PC Upgrade workshop"*), drag-to-resize cards, inline note editing (`✎`), `+ Note`, `📁 Builds`, and one-click **`📤 Export`** to standalone HTML.
- **Talker / Builder Split & Orbiting Worker Sprites:** Voice chat stays fast and uninterrupted while background **Builder** agents write code/interactive HTML widgets (saved to `Documents\MrHandy-Builds` and auto-pinned to The Workshop), **Research** agents dig online, and **Watchers/Reminders** run on schedule—with animated **orbiting mini-drones**, a live status ticker, formatted Markdown results + **Model** badges, and one-click **⚡ Retry Smarter** escalation to **Gemini 4 Carbon**.
- **File-Backed Persistent Memory + User Profile Table (`🧠 Memory`):**
  - Compact **User Profile & Defaults** table (`Location`, `Preferred Browser`, `Music Service`, `Units`) + searchable/filterable Project & Note accordion cards mirrored to `memory.md` and auto-injected into every session.
  - **Suggested vs. Explicit Guardrail:** Explicit *"Remember that…"* saves immediately; inferred facts queue as amber **`PENDING`** suggestions with one-click **`✓ Keep` / `✕ Dismiss`** buttons right in Chat and Settings.

### Multi-Provider Engines & 12-Pattern Smart Routing
- **3-Way Main Mode Cycling + Full OpenRouter Parity & Automatic Failover:** Switch effortlessly between **Online Gemini 4 Live**, **External Provider (OpenRouter / OpenAI with live capability-badged 300+ Model Browser, `✨ AI Recommend`, Dual-Tier Fast vs. Smart Auto-Routing, live Web Search/Slickdeals, Image Gen, and Windows-MCP PC Control)**, and **100% Offline Local Qwen4 ($0)** via LM Studio—with **automatic credit-depleted failover** from Gemini straight to OpenRouter or Local!
- **Instant Timers, Voice Routines & Smart Clipboard (`<300ms`, `$0`):**
  - **Instant Timers & Countdown Chip:** *"Set a 12-minute pizza timer"* displays a live ticking countdown chip on Mr. Handy with chime + spoken British alarm.
  - **Custom Voice Routines (`⚡ Routines`):** Create multi-step voice macros in Settings (*"Gaming Mode"*, *"Morning Brief"*, *"Focus Mode"*) that fire in `<300ms` across all modes.
  - **Smart Clipboard Transformer:** *"Fix the grammar on my clipboard"* or *"Turn my clipboard into bullet points"* rewrites and copies the clean text right back to your Windows clipboard.
- **1-Click In-App Auto-Updater & Internal Logs/Debug Tab:** Background update check + verified in-app `.exe` download with live progress bar and silent in-place **Restart & Install**, plus a persistent **Settings → Logs & Debug** tab and native right-click Cut/Copy/Paste everywhere!
- **Instant Fast-Path Engine (<350ms, $0):**
  - **Instant Weather:** Pre-flight checks your Profile location (asks first if unknown!) and hits Open-Meteo in **<350ms ($0)**.
  - **Instant Music & Now Playing:** *"Play Ott"* (Spotify, YouTube Music, Apple Music, Amazon Music, or free YouTube auto-play) and *"What song is playing?"* (**<200ms** Windows media check).
  - **Instant App Launcher & Window Control:** Launch Firefox, Chrome, Steam, Discord, Spotify, Calculator, VS Code, Terminal, or control volume, media, snap/maximize/minimize/close windows, lock PC, check CPU/RAM vitals, and local time—all in **<150ms** without touching the screenshot agent.
  - **Slickdeals + Fast Web Search:** Deal/discount queries automatically blend live **Slickdeals** listings with minimal-thinking Google Search grounding (15s cap + `$0` DuckDuckGo fallback).
- **Skydive-Style Glowing Screen Highlights & Live PC Control:** Draw click-through neon highlights over any Windows app (*"Point at the settings button"*), or let **Gemini 4 Neon** + **Windows-MCP** (UIA Turbo + Set-of-Mark + Batched Actions) operate apps with live voice steering, jitter-proof >140px mouse-grab abort, and double-`Esc` kill switch.
- **Local Whisper Dictation, Natural British Neural Voice & TV-Proof Wake Word:** True Hold-to-Talk (`Ctrl+Space`), Hands-Free AUTO (muting mic lets Mr. Handy finish speaking!), **100% Local Neural Whisper STT (`faster-whisper`)** with 450ms pre-roll buffer, **natural `$0` British Neural TTS (`en-GB-RyanNeural` / `ThomasNeural`)** for Local & External modes, **Rapid / Terse Voice Mode**, and a **$0 Local Wake Word (`"Hey Handy"`)** with TV-Proof Strictness slider and automatic mic sleep after music starts or 9s of silence.
- **Typed Pop-Up Cards & Nano Banana Art:** Copyable recipes, checklists, comparison tables, bar charts, and code cards (re-openable from Chat), plus **Nano Banana 2.1 / 3** custom artwork (say *"use your best image model"* for Nano Banana 3, auto-saved to `Pictures\MrHandy`).

---

## Quick Start

1. Launch Mr. Handy and open **Connections & API** (opens automatically on first run).
2. Paste your **Gemini Studio API key** (and/or optional **OpenRouter / OpenAI key**), or start **LM Studio** (`qwen/qwen4-35b-a3b`) for $0 offline AI.
3. *(Optional)* Fill in your **Location** & **Music Service** under **Settings → Memory → User Profile & Defaults**, and click **Install Windows-MCP** for hands-free PC control.
4. Click **Save & Launch Mr. Handy**!
   - **Hold `Ctrl+Space`** (any app) to speak; release to send.
   - **Click `PTT` / `AUTO`** badge to switch Push-to-Talk vs. Hands-Free.
   - **Left-click** Mr. Handy to open/close Chat, Visuals, & Agents; **Right-click** for 3 fun butler animations.
   - Click **`?`** in the Chat header anytime for the built-in **How to Use Guide**.

---

## Build From Source (Developers)

Requires **Node.js 20+** on Windows 10/11:

```powershell
git clone https://github.com/FriedSushi87/mr-handy.git
cd mr-handy
npm install
npm start        # Run in dev mode
npm run dist     # Build NSIS Setup.exe + Portable .exe into release/
```

## License

MIT — see [LICENSE](LICENSE).
