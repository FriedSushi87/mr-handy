<p align="center">
  <img src="build/icon.png" alt="Mr. Handy" width="140" />
</p>

<h1 align="center">Mr. Handy — Local-First Windows &amp; Android AI Butler (Alpha v0.9)</h1>

<p align="center">
  <a href="https://github.com/FriedSushi87/mr-handy/releases"><img src="https://img.shields.io/github/downloads/FriedSushi87/mr-handy/total?style=flat-square&color=3be8b0" alt="GitHub Downloads" /></a>
  <a href="https://github.com/FriedSushi87/mr-handy/releases/latest"><img src="https://img.shields.io/github/v/release/FriedSushi87/mr-handy?include_prereleases&style=flat-square&color=4fa8ff" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-0ea5e9?style=flat-square" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/Android-8.0%2B%20Companion-34d399?style=flat-square" alt="Android 8.0+" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a855f7?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  A private, local-first, BYOK voice, vision &amp; multi-agent butler ecosystem spanning <strong>Windows 10/11</strong> and <strong>Android</strong>.<br/>
  Features a floating 3-armed British robot butler on both devices, <strong>&lt;300ms ($0) instant command fast-paths</strong>, <strong>Windows WASAPI per-app audio &amp; PC-only notification controls</strong>, <strong>100% offline Piper British neural voice</strong> on both PC and Android, <strong>The Workshop</strong> visual board, <strong>Persistent Memory</strong>, <strong>Gemini 4 + OpenRouter</strong>, and <strong>$0 Local Qwen4</strong>.
</p>

---

## Downloads (Windows 10/11 x64 + Android APK)

Grab the latest pre-built binaries from the [**Releases page**](https://github.com/FriedSushi87/mr-handy/releases):

- **`Mr. Handy Setup 0.9.x.exe`** — Windows installer (Desktop &amp; Start Menu shortcuts + in-app auto-updater).
- **`Mr. Handy 0.9.x.exe`** — Standalone Windows portable executable (no installation required).
- **`Mr-Handy-Companion-v0.9.x.apk`** (+ `.sha256`) — Native Kotlin / Jetpack Compose Android Companion app with in-app SHA-256 verified auto-updates.

> **BYOK Privacy:** Zero bundled API keys or telemetry. Keys are encrypted locally via **Windows DPAPI** (`safeStorage`) and **Android Keystore (AES-256-GCM)**, or run 100% offline ($0) via LM Studio + Piper Neural TTS.

---

## Key Features

### Windows Desktop Butler (`electron/`, `renderer/`)
- **Per-App Audio Mixer (WASAPI) &amp; PC-Only Notifications (`<100ms`, `$0`):** Mute/unmute or set volume per app (*"Mute Discord"*, *"Set Spotify volume to 40%"*) and silence Windows notifications/sounds strictly on your PC without touching Discord's cloud Do Not Disturb (so phone alerts keep working!).
- **3-Way AI Routing + Automatic Failover:** Switch seamlessly between **Gemini 4 Live**, **OpenRouter / OpenAI (300+ models with dual-tier routing)**, and **100% Offline Local Qwen4 ($0)** via LM Studio.
- **Instant Fast-Path Engine (`<300ms`, `$0`):** Natural timers &amp; snooze (*"Set a 12-minute pizza timer"*, *"Extend tea by 2 minutes"*), Voice Routines (*"Focus Mode"*, *"Gaming Mode"*), Open-Meteo Weather, Spotify/YouTube Music auto-play &amp; Now Playing, window snapping, and live CPU/RAM vitals.
- **The Workshop (`🛠 Workshop`) &amp; Background Workers:** Pan-and-zoom visual board with named project boards, HTML export, orbiting Researcher/Builder/Watcher/Reminder agents, and Persistent Memory with approval guardrails &amp; sync tombstones.
- **Cross-Platform Speech Parity:** Detailed Markdown lists/tables stay cleanly formatted on screen while TTS reads a crisp 1–2 sentence vocal summary (with optional **Auto-speak typed replies** toggle).
- **100% Offline British Neural Voice (Piper `en_GB-alan-medium`):** Optional 1-click download for crisp air-gapped British speech alongside Edge Neural TTS &amp; local `faster-whisper` dictation.

### Native Android Companion (`android-companion/`)
- **Floating Micro-Robot Overlay:** Draggable animated butler over any app; **single-tap** to expand floating chat, **double-tap or hold** for zero-expand voice listening, **tap outside** to minimize, **swipe up** to tuck into the notification bar, or trigger via Android **System Assist** / Quick Settings Tile.
- **Standalone + Linked Hybrid Operation:** Works independently when your PC is asleep with **34 non-root on-device tools** — direct **Gemini Google Search Grounding**, Android 11+ Accessibility Screen Vision (`android_see_screen`), silent Alarm/Timer &amp; Calendar APIs, local Kotlin fast-delete alarm &amp; Spotify-play macros, Contacts/SMS/Location, and Markdown chat bubbles.
- **100% Offline British Neural Voice on Android (Sherpa-ONNX + Piper Alan):** Optional ~21 MB 1-click download inside **Config → Voice &amp; Speech** for smooth on-device British neural speech even completely offline.
- **Bidirectional PC Companion Bridge (`:17892`):** Pair via QR code or 6-digit code (with 5-attempt lockout &amp; deep-link confirmation), sync Memory/Profile/Chat History/Routines, transfer files in both directions, and run real Windows PC tools from your phone with **1-tap Undo** in the Activity tab.

---

## Build &amp; Test From Source

### Windows Desktop (Node.js 20+)
```powershell
git clone https://github.com/FriedSushi87/mr-handy.git
cd mr-handy
npm install
npm test         # Compiles TypeScript and runs all automated tests
npm start        # Launch Electron in dev mode
npm run dist     # Package NSIS Setup.exe + Portable .exe into release/
```

### Android Companion (JDK 17 + Android SDK)
```powershell
cd android-companion
.\gradlew.bat testDebugUnitTest assembleDebug lintDebug --no-daemon
```

## License

MIT — see [LICENSE](LICENSE).
