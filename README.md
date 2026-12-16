<p align="center">
  <img src="build/icon.png" alt="Mr. Handy" width="140" />
</p>

<h1 align="center">Mr. Handy — Floating AI Desktop Butler (Alpha v0.2)</h1>

<p align="center">
  A retro-futuristic, animated 3-armed hovering AI butler for Windows 10/11.<br/>
  Powered by <strong>Gemini 4 Live</strong> (British butler voice), <strong>Gemini 4 Carbon / Neon</strong> deep reasoning escalation, <strong>Nano Banana</strong> art generation, live Google Search, direct <strong>Windows-MCP</strong> desktop control, and <strong>100% offline ($0) local AI</strong> via LM Studio.
</p>

---

## Download (Windows 10/11 x64)

Grab the latest pre-built binaries from the [**Releases page**](https://github.com/FriedSushi87/mr-handy/releases):

- **`Mr. Handy Setup 0.2.0-alpha.1.exe`** — Standard Windows installer (Desktop & Start Menu shortcuts + clean uninstaller).
- **`Mr. Handy 0.2.0-alpha.1.exe`** — Standalone portable executable (double-click to run, no installation required).

> **Windows SmartScreen Note:** Because this early alpha `.exe` is not code-signed yet, Windows Defender SmartScreen will show *"Windows protected your PC"* on first launch. Click **More info → Run anyway** to start Mr. Handy.

---

## Highlights & Capabilities

- **Animated 3-Armed Hovering Robot (or Fluid Glass Orb):** 60fps transparent floating overlay with distinct animations for **Thinking** (orbiting thought orbs), **Searching** (sweeping cyan radar), **Painting** (swirling sparkles), and **Operating PC** (amber orbital ring), plus **3 interactive fun emotes** when you right-click him!
- **True Global Hold-to-Talk (`Ctrl+Space`) & Hands-Free AUTO:** Hold your custom hotkey from *any* Windows app—in PTT mode, Mr. Handy waits 100% until you release the key (no mid-sentence cutoffs!). Or switch to **AUTO** mode with configurable Pause Tolerance (`Quick` / `Normal` / `Patient`).
- **Live “Heard You” Whisper Pill:** Instantly displays what Mr. Handy heard right above his chassis as you speak.
- **Smart Model Escalation ("Think Deeper"):** Fast everyday chat stays on **Gemini 4 Live**, while tough coding, math, strategy, or troubleshooting escalates upward to **Gemini 4 Carbon** or **Neon** automatically—or on demand when you say *"think deeper"*, *"think harder"*, *"use your smarter model"*, or *"deep dive"*.
- **Screen & Clipboard Vision:** Say *"Look at my screen"* (auto-tracks whichever monitor your cursor is on) or *"Check my clipboard"*.
- **Auto-Expanding Visual Pop-Cards:** Shows generated art, screenshots, and rich text cards with hover-pause, **Keep Open / Pin**, and one-click **Copy**.
- **Custom Artwork & Live Web Search:** Generates saved images via **Nano Banana** and performs live web searches with clickable citations.
- **Direct PC Control (`windows-mcp`):** Ask Mr. Handy to open apps, navigate interfaces, or install software directly on Windows (with safety approval prompt or optional auto-authorize).
- **100% Offline Local Mode ($0):** Flip **Online → Local** to run completely privately using Windows offline speech recognition + local **LM Studio** (tested with `qwen/qwen4-35b-a3b`).
- **BYOK Privacy:** Zero API keys or telemetry are bundled. Your Gemini Studio API key is encrypted locally using Windows DPAPI (`safeStorage`).

---

## Quick Start

1. Launch Mr. Handy and open **Connections & API** (opens automatically on first run).
2. Click **Open Google AI Studio ↗**, copy your Gemini API key, paste it in, and click **Test Key**.
3. Pick your microphone and test the live meter under **Voice, Mic & Persona**.
4. *(Optional)* Start **LM Studio** (`qwen/qwen4-35b-a3b`) for $0 offline mode, or click **Install Windows-MCP** for hands-free PC control.
5. Click **Save & Launch Mr. Handy**!
   - **Hold `Ctrl+Space`** (any app) to speak; release to send.
   - **Click `PTT` / `AUTO`** badge on Mr. Handy to toggle Push-to-Talk vs. Hands-Free.
   - **Left-click** Mr. Handy to open/close Chat History (or hush him while speaking; `Esc` also silences).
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

## Feedback & Bug Reports

This is an **early community alpha**—feedback, bug reports, and ideas are very welcome!
If you hit a snag, click **Copy Debug Report** under **Settings → Connections & API** (your API key is automatically redacted) and open an issue in this repo.

## License

MIT — see [LICENSE](LICENSE).
