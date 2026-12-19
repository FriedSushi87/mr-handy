# Mr. Handy Alpha v0.4

This release introduces several exciting features, particularly focused on offline speed, zero-cost intelligence, and smart optimizations for the AI vision layer. 

### What's New
* **Local Wake Word ("Hey Handy"):** A lightweight, 100% offline Windows `.NET` speech engine wake word with $0 API cost and <1% CPU usage.
* **$0 DuckDuckGo Web Search:** Mr. Handy can now search the web for free when using the offline LM Studio Qwen4 model via HTML scraping.
* **Smart Eye Pixel-Diffing:** Radically reduced latency and cost by cropping and diffing screens. Static screens no longer waste vision tokens; it only sends the changed bounding box.
* **MCP Turbo:** Accelerated PC control actions by routing browser and link clicks directly through optimized CLI commands (`Start-Process`) instead of manual UI driving when possible. 
* **Built-in Auto-Updater:** You can now check for and install updates directly from the Mr. Handy settings wizard.
* **OpenRouter / OpenAI Compatibility:** Added an experimental endpoint provider field to use alternative models like Claude 3.5 Sonnet for deep background tasks.
* **UI & Stability Fixes:** Frameless titlebar flicker patched for Windows 11, faster chat rendering, better chronological syncing between tools and voice, and a smarter pause tolerance logic.

*Note: This is an Alpha release. Make sure LM Studio is running if you want to use the offline Qwen features.*