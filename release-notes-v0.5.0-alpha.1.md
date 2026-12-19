# Mr. Handy Alpha v0.5.0 — UIA Turbo Engine & Instant Quick Actions

Alpha v0.5.0 is a major speed, intelligence, and reliability overhaul for Windows desktop control, vision efficiency, and pop-up visual cards.

### What's New in v0.5.0
* **Windows UI Automation (UIA) + Set-of-Mark (SoM) Overlays:** Persistent .NET UIA worker scans the active window's interactive controls (`e1`, `e2`, ...) in ~60–150ms with **0 vision tokens**, detects the active monitor automatically, and stamps crisp numbered Set-of-Mark tags onto settled screenshots for pixel-accurate clicking across Firefox, Chrome, Edge, Discord, and native Windows apps.
* **Batched MCP Actions + Focus-Shift Guardrail + Clipboard Paste:** Chain clicks (`click_id`, `click_text`, `click_xy`), instant Win32 Clipboard Paste (for text > 4 chars), hotkeys, and local UI stability polling (`wait_stable`) in **one model turn** with `capture_after: true` (halving LLM round-trips!). Automatically halts if an unexpected dialog or UAC prompt steals focus.
* **Instant Local Windows Quick Actions (<150ms, $0 extra tokens):** Say *"Pause music"*, *"Skip track"*, *"Mute my PC"*, *"Turn volume up"*, *"Snap this window left"*, *"Show desktop"*, *"Open sound settings"*, or *"What's eating my RAM?"*—executes locally in ~150ms without launching the full desktop agent.
* **5×–10× Faster Vision & Screenshot Pruning:** Automatically compresses raw `windows-mcp` PNGs to ≤1280px JPEGs, prunes older screenshots to keep only the 2 most recent frames in context, and upgrades Smart Eye to **64×36 localized Dirty-Rect ROI cropping**.
* **Typed Pop-Up UI Cards + Voice/Visual Split + Re-Open from Chat:** Dedicated `show_recipe`, `show_checklist`, `show_comparison`, `show_chart` (horizontal bar charts), `show_code`, and `show_card` tools let Mr. Handy speak one concise sentence while popping up a clean, copyable card. Every card now includes a clickable **`✨ Open "…"`** button inside Chat history so you can re-open it anytime (pinned open!).
* **On-Demand App Micro-Skills & Safety Guardrails:** Dynamically loads compact workflow skills for Discord, Gmail, Steam, Windows Settings, Browsers, and Canvas apps, plus programmatic safety gates blocking destructive PowerShell commands and unauthorized irreversible clicks (`Place Order`, `Buy Now`, `Delete Account`, `Send`).
* **Online + Offline Wake Word & One-Click Sleep:** Fixed `"Hey Handy"` wake word to work reliably in **both** Online Gemini Live and Local Qwen modes, with a glowing red **Mic** / **`Esc`** sleep toggle to turn listening off cleanly.
* **Speed Telemetry:** Desktop Control summaries now show exact step count and wall-clock time (e.g., `2 steps in 1.8s`).

> **BYOK Privacy:** Zero API keys or telemetry are bundled. Bring your own Gemini Studio API key (stored encrypted via Windows DPAPI) or run 100% offline ($0) with LM Studio Qwen4.
