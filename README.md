<p align="center">
  <img src="build/icon.png" alt="Mr. Handy" width="140" />
</p>

<h1 align="center">Mr. Handy — Open-Source Skydive-Style AI Desktop Butler for Windows (Alpha v0.6)</h1>

<p align="center">
  <a href="https://github.com/FriedSushi87/mr-handy/releases"><img src="https://img.shields.io/github/downloads/FriedSushi87/mr-handy/total?style=flat-square&color=3be8b0" alt="GitHub Downloads" /></a>
  <a href="https://github.com/FriedSushi87/mr-handy/releases/latest"><img src="https://img.shields.io/github/v/release/FriedSushi87/mr-handy?include_prereleases&style=flat-square&color=4fa8ff" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0ea5e9?style=flat-square" alt="Windows 10/11" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a855f7?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  An open-source, <strong>Skydive-inspired</strong> voice &amp; vision desktop co-pilot for Windows—styled as a floating 3-armed British robot butler.<br/>
  Draws <strong>glowing click-through highlights</strong> directly on your screen, controls Windows apps with <strong>live mid-task voice steering</strong> &amp; <strong>jitter-proof kill switch</strong>, runs <strong>persistent background agents &amp; watchers</strong>, escalates hard questions to <strong>Gemini 4 Carbon / Neon</strong>, and drops to <strong>100% offline ($0) local Qwen4</strong> in one click.
</p>

---

## Download (Windows 10/11 x64)

Grab the latest pre-built binaries from the [**Releases page**](https://github.com/FriedSushi87/mr-handy/releases):

- **`Mr. Handy Setup 0.6.0-alpha.1.exe`** — Standard Windows installer (Desktop &amp; Start Menu shortcuts + clean uninstaller).
- **`Mr. Handy 0.6.0-alpha.1.exe`** — Standalone portable executable (double-click to run, no installation required).

> **Windows SmartScreen Note:** Because this early alpha `.exe` is not code-signed yet, Windows Defender SmartScreen will show *"Windows protected your PC"* on first launch. Click **More info → Run anyway** to start Mr. Handy.
>
> **BYOK Privacy:** Zero API keys or telemetry are bundled. Your Gemini Studio API key is encrypted locally via Windows DPAPI (`safeStorage`), or flip to **Local** mode for $0 offline use via LM Studio.

---

## Why Mr. Handy? (Skydive-Style Co-Pilot Built for Windows)

While OpenAI’s **Skydive** is currently macOS-only and requires a $100–$500/mo subscription, **Mr. Handy** brings real-time voice, glowing on-screen visual guidance, and hands-free PC automation directly to **Windows 10/11**—free, open-source, and plug-and-play with a GUI installer:

- **The Workshop (`🛠 Workshop`) Infinite Visual Stage + Named Project Boards:** An API-driven (`127.0.0.1:17890`) pan-and-zoom visual workbench where you and Mr. Handy can pin live HTML widgets, comparison tables, research cards, and notes side-by-side. Create, switch, and persist multiple **Named Project Boards** by voice (*"Open my PC Upgrade workshop"*) or toolbar dropdown.
- **Talker / Builder Split &amp; Orbiting Worker Sprites:** Voice chat stays fast and live while background **Builder** agents write code/interactive HTML widgets (saved to `Documents\MrHandy-Builds` and auto-pinned to The Workshop), **Research** agents dig online, and **Watchers/Reminders** run on schedule—complete with **orbiting mini-drone sprites**, a live status ticker under Mr. Handy, formatted Markdown results + assigned model badges, and one-click **⚡ Retry Smarter** escalation to Gemini 4 Carbon.
- **File-Backed Persistent Memory with Approval Guardrail (`🧠 Memory` Tab):** Structured `memories.json` + readable `memory.md` auto-injected into Gemini Live &amp; Local Qwen4 prompts so important preferences and projects survive session expirations. Includes an expandable accordion UI (edit/delete) plus a **Suggested vs. Explicit Guardrail** (explicit *"Remember that…"* saves immediately; inferred facts queue as `PENDING` with one-click `✓ Keep` / `✕ Dismiss` in Chat &amp; Settings).
- **Rapid / Terse Voice Mode:** Switch between `Classic British Butler` and snappy `Rapid / Terse` line-cook confirmations in Settings → Voice.
- **Glowing On-Screen Co-Pilot Highlights (Skydive-Style):** Say *"Highlight where the settings button is on my screen"* or *"Point at the search bar"*—Mr. Handy renders glowing, **100% click-through** neon boxes, target rings, and callout labels directly over any Windows app or browser. Double-tap `Esc` to clear anytime.
- **Direct Windows PC Control (`windows-mcp`) + Live Voice Steering:** Open Steam, navigate websites, switch accounts, organize files, or install apps by voice. Speak mid-task to redirect him (*"Wait, click Store instead"*), or reclaim control instantly with a **jitter-proof >140px mouse-grab** (immune to optical gaming mouse micro-jitter!) or global **double-`Esc`**.
  - *Tip:* **Gemini 4 Neon** (default) is strongly recommended for accurate multi-step UI navigation; direct URL/Steam launches short-circuit in ~1–2 seconds with zero 10s MCP lockouts!
- **Persistent Background Agents, Watchers &amp; Reminders (`Agents` Tab):** Spin up parallel async research workers, recurring deal/news monitors (*"Every 30 minutes check Steam for Star Trek deals"*), or spoken timers (*"Remind me in 10 minutes…"*)—persisted across restarts, without blocking your live voice chat.
- **Anti-Cutoff Hold-to-Talk (`Ctrl+Space`) &amp; Hands-Free AUTO:** Hold your global hotkey from *any* app or game—in PTT mode, Mr. Handy waits 100% until you release the key (even if you pause mid-sentence). Includes a live **"Heard: …"** whisper pill, dedicated **Stop Voice (`■` / `Esc`)** button, and configurable AUTO Pause Tolerance (`Quick` / `Normal` / `Patient`).
- **Smart Tiered Model Routing &amp; Cost Control:**
  - Everyday British voice chat runs fast &amp; cheap on **Gemini 4 Live** with automatic **sliding-window context compression** (keeps follow-up context sharp without token bloat over long sessions).
  - Hard coding/math/strategy—or saying *"think deeper"*, *"think harder"*, *"use your smarter model"*, or *"deep dive"*—escalates upward to **Gemini 4 Carbon** or **Neon**.
  - **Live Web Search** with clickable source links + **Formatted Markdown &amp; Tables** in Chat.
  - **Nano Banana** custom artwork generation (auto-saved to your Pictures folder) &amp; **copyable rich-text pop-cards** (recipes, lists, steps) with hover-pause, **Keep Open**, and one-click **Copy**.
- **100% Offline Local Mode ($0):** Flip **Online → Local** to run completely privately using pre-warmed Windows offline speech recognition + **LM Studio** (tested with `qwen/qwen4-35b-a3b`).
- **Animated 3-Armed Robot (or Fluid Glass Orb):** 60fps frameless overlay with distinct animations for *Thinking*, *Searching*, *Painting*, and *Operating PC*, plus **3 fun interactive butler emotes** on right-click!

---

## Quick Start

1. Launch Mr. Handy and open **Connections &amp; API** (opens automatically on first run).
2. Click **Open Google AI Studio ↗**, paste your Gemini API key, and click **Test Key**.
3. Pick your microphone and test the live meter under **Voice, Mic &amp; Persona**.
4. *(Optional)* Click **Install Windows-MCP** for hands-free PC control, or start **LM Studio** (`qwen/qwen4-35b-a3b`) for $0 offline AI.
5. Click **Save &amp; Launch Mr. Handy**!
   - **Hold `Ctrl+Space`** (any app) to speak; release to send.
   - **Click `PTT` / `AUTO`** badge on Mr. Handy to switch Push-to-Talk vs. Hands-Free.
   - **Left-click** Mr. Handy anytime to open/close Chat History, Visuals, &amp; Agents.
   - **Click `■` / `■ Stop Voice` (or press `Esc`)** to stop him talking immediately.
   - **Right-click** Mr. Handy for 3 fun butler animations.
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

---

## Feedback &amp; Bug Reports

This is an **early community alpha**—feedback, bug reports, and ideas are very welcome!
If you hit a snag, click **Copy Debug Report** under **Settings → Connections &amp; API** (your API key is automatically redacted) and open an issue in this repo.

## License

MIT — see [LICENSE](LICENSE).
