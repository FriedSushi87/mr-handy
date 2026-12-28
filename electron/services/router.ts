import { clipboard, desktopCapturer, screen } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ExternalMcpToolDef } from './mcpHub';
import { intentClassifier } from './intentClassifier';
import { CommandPackToggles } from './settingsStore';
import { uiaWorker } from './uiaEngine';

const execFileAsync = promisify(execFile);

export interface ScreenCaptureResult {
  base64Jpeg: string;
  dataUrl: string;
  width: number;
  height: number;
  displayLabel: string;
  displayBounds: { x: number; y: number; width: number; height: number };
}

export interface DisplayInfo {
  id: string;
  label: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export function listAvailableDisplays(): DisplayInfo[] {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d, idx) => ({
    id: String(d.id),
    label: `Monitor ${idx + 1} (${d.size.width}×${d.size.height})${d.id === primary.id ? ' — Primary' : ''}`,
    width: d.size.width,
    height: d.size.height,
    isPrimary: d.id === primary.id,
  }));
}

export async function capturePrimaryScreen(
  maxWidth = 1280,
  maxHeight = 720,
  monitorMode = 'cursor'
): Promise<ScreenCaptureResult> {
  const allDisplays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  let targetDisplay = primaryDisplay;
  if (monitorMode === 'cursor') {
    const pt = screen.getCursorScreenPoint();
    targetDisplay = screen.getDisplayNearestPoint(pt) || primaryDisplay;
  } else if (monitorMode && monitorMode !== 'primary') {
    const match = allDisplays.find((d) => String(d.id) === monitorMode);
    if (match) targetDisplay = match;
  }

  const displayIdx = Math.max(0, allDisplays.findIndex((d) => d.id === targetDisplay.id));
  const scale = targetDisplay.scaleFactor || 1;
  const width = Math.min(maxWidth, Math.round(targetDisplay.size.width * scale));
  const height = Math.min(maxHeight, Math.round(targetDisplay.size.height * scale));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height },
  });

  if (!sources.length) {
    throw new Error('No screen sources available for capture.');
  }

  const chosen =
    sources.find((s) => s.display_id === String(targetDisplay.id)) ||
    sources[displayIdx] ||
    sources[0];

  const jpegBuffer = chosen.thumbnail.toJPEG(78);
  const base64Jpeg = jpegBuffer.toString('base64');
  const size = chosen.thumbnail.getSize();

  return {
    base64Jpeg,
    dataUrl: `data:image/jpeg;base64,${base64Jpeg}`,
    width: size.width,
    height: size.height,
    displayLabel: `Monitor ${displayIdx + 1}`,
    displayBounds: {
      x: targetDisplay.bounds.x,
      y: targetDisplay.bounds.y,
      width: targetDisplay.bounds.width,
      height: targetDisplay.bounds.height,
    },
  };
}

let lastSmartEyeSignature: Uint8Array | null = null;

export function resetSmartEyeCache(): void {
  lastSmartEyeSignature = null;
}

/**
 * Smart Eye ROI & Dirty-Rect Pixel-Diff Capture (#6 & #7):
 * Compares a 64x36 downsampled grid against the previous frame at a ~1.5% localized change threshold.
 * - Skips uploading unchanged static screens (~80% fewer vision tokens!).
 * - When only a localized area changes (<35% of screen, e.g. a popup/menu/dialog), crops to that
 *   "Dirty Rect" with generous padding so Gemini Live receives a crisp, ultra-compact frame!
 */
export async function captureSmartEyeFrame(
  monitorMode = 'cursor',
  useDiff = true
): Promise<{ skippedUnchanged: boolean; dirtyCrop?: boolean; shot?: ScreenCaptureResult }> {
  const allDisplays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  let targetDisplay = primaryDisplay;
  if (monitorMode === 'cursor') {
    const pt = screen.getCursorScreenPoint();
    targetDisplay = screen.getDisplayNearestPoint(pt) || primaryDisplay;
  } else if (monitorMode && monitorMode !== 'primary') {
    const match = allDisplays.find((d) => String(d.id) === monitorMode);
    if (match) targetDisplay = match;
  }

  const displayIdx = Math.max(0, allDisplays.findIndex((d) => d.id === targetDisplay.id));
  const scale = targetDisplay.scaleFactor || 1;
  const width = Math.min(1280, Math.round(targetDisplay.size.width * scale));
  const height = Math.min(720, Math.round(targetDisplay.size.height * scale));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height },
  });
  if (!sources.length) {
    throw new Error('No screen sources available for capture.');
  }

  const chosen =
    sources.find((s) => s.display_id === String(targetDisplay.id)) ||
    sources[displayIdx] ||
    sources[0];

  let outputImage = chosen.thumbnail;
  let dirtyCrop = false;

  if (useDiff) {
    try {
      const GW = 64;
      const GH = 36;
      const tiny = chosen.thumbnail.resize({ width: GW, height: GH }).toBitmap();
      const sig = new Uint8Array(tiny.buffer, tiny.byteOffset, tiny.byteLength);
      if (lastSmartEyeSignature && lastSmartEyeSignature.length === sig.length) {
        let changedCells = 0;
        let minX = GW;
        let minY = GH;
        let maxX = -1;
        let maxY = -1;
        const totalCells = GW * GH;

        for (let y = 0; y < GH; y++) {
          for (let x = 0; x < GW; x++) {
            const off = (y * GW + x) * 4;
            const d =
              Math.abs(sig[off] - lastSmartEyeSignature[off]) +
              Math.abs(sig[off + 1] - lastSmartEyeSignature[off + 1]) +
              Math.abs(sig[off + 2] - lastSmartEyeSignature[off + 2]);
            if (d > 26) {
              changedCells++;
              if (x < minX) minX = x;
              if (y < minY) minY = y;
              if (x > maxX) maxX = x;
              if (y > maxY) maxY = y;
            }
          }
        }

        const changedRatio = changedCells / totalCells;
        // Skip static frames (<1.2% localized pixels changed)
        if (changedRatio < 0.012) {
          return { skippedUnchanged: true };
        }

        // Dirty-Rect Crop: if a localized UI region (<32% of screen) changed, send padded crop
        if (changedRatio < 0.32 && maxX >= minX && maxY >= minY) {
          const fullSz = chosen.thumbnail.getSize();
          const padX = Math.round(fullSz.width * 0.08);
          const padY = Math.round(fullSz.height * 0.08);
          const rx = Math.max(0, Math.floor((minX / GW) * fullSz.width) - padX);
          const ry = Math.max(0, Math.floor((minY / GH) * fullSz.height) - padY);
          const rx2 = Math.min(fullSz.width, Math.ceil(((maxX + 1) / GW) * fullSz.width) + padX);
          const ry2 = Math.min(fullSz.height, Math.ceil(((maxY + 1) / GH) * fullSz.height) + padY);
          const rw = rx2 - rx;
          const rh = ry2 - ry;
          if (rw >= 180 && rh >= 120 && rw * rh < fullSz.width * fullSz.height * 0.55) {
            outputImage = chosen.thumbnail.crop({ x: rx, y: ry, width: rw, height: rh });
            dirtyCrop = true;
          }
        }
      }
      lastSmartEyeSignature = new Uint8Array(sig);
    } catch {
      // fall through and send full frame
    }
  }

  const jpegBuffer = outputImage.toJPEG(74);
  const base64Jpeg = jpegBuffer.toString('base64');
  const size = outputImage.getSize();

  return {
    skippedUnchanged: false,
    dirtyCrop,
    shot: {
      base64Jpeg,
      dataUrl: `data:image/jpeg;base64,${base64Jpeg}`,
      width: size.width,
      height: size.height,
      displayLabel: `Monitor ${displayIdx + 1}${dirtyCrop ? ' (Dirty-Rect ROI)' : ''}`,
      displayBounds: {
        x: targetDisplay.bounds.x,
        y: targetDisplay.bounds.y,
        width: targetDisplay.bounds.width,
        height: targetDisplay.bounds.height,
      },
    },
  };
}

/**
 * $0 Free Web Search for Local Qwen4 mode (uses DuckDuckGo HTML — zero API keys or Gemini credits!).
 */
export async function searchDuckDuckGoFree(query: string): Promise<{
  contextText: string;
  sources: Array<{ title: string; url: string }>;
}> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { contextText: '', sources: [] };

  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return { contextText: '', sources: [] };
  const html = await res.text();

  const decodeEntities = (s: string) =>
    s
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const sources: Array<{ title: string; url: string }> = [];
  const lines: string[] = [];

  const titleRegex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;

  const titles: Array<{ href: string; title: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = titleRegex.exec(html)) && titles.length < 5) {
    let href = m[1];
    const uddg = href.match(/uddg=([^&]+)/);
    if (uddg) {
      try {
        href = decodeURIComponent(uddg[1]);
      } catch {
        // keep raw
      }
    }
    if (/^https?:\/\//i.test(href)) {
      titles.push({ href, title: decodeEntities(m[2]) });
    }
  }

  const snippets: string[] = [];
  while ((m = snippetRegex.exec(html)) && snippets.length < 5) {
    snippets.push(decodeEntities(m[1]));
  }

  for (let i = 0; i < titles.length; i++) {
    const t = titles[i];
    const snip = snippets[i] || '';
    sources.push({ title: t.title, url: t.href });
    lines.push(`${i + 1}. ${t.title} (${t.href})${snip ? `\n   ${snip}` : ''}`);
  }

  return {
    contextText: lines.join('\n'),
    sources,
  };
}

/**
 * Fast $0 Slickdeals RSS Deal Search (frontpage & community deals, no API key required).
 */
export async function searchSlickdealsFree(
  query: string
): Promise<{ contextText: string; sources: Array<{ title: string; url: string }> }> {
  const cleanTopic = query
    .replace(
      /\b(find|check|search|for|any|good|best|current|today|latest|deals|deal|discounts|discount|sales|sale|on|slickdeals|once a day|daily|watcher|monitor|price|prices)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const url = cleanTopic
    ? `https://slickdeals.net/newsearch.php?mode=popdeals&searcharea=deals&searchin=first&rss=1&q=${encodeURIComponent(cleanTopic)}`
    : 'https://slickdeals.net/newsearch.php?mode=frontpage&searcharea=deals&searchin=first&rss=1';

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MrHandy/0.7',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return { contextText: '', sources: [] };
    const xml = await res.text();

    const stripCdata = (s: string) =>
      s
        .replace(/^<!\[CDATA\[/, '')
        .replace(/\]\]>$/, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();

    const sources: Array<{ title: string; url: string }> = [];
    const lines: string[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) && lines.length < 6) {
      const block = m[1];
      const tMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const lMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const pMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const title = tMatch ? stripCdata(tMatch[1]) : '';
      const link = lMatch ? stripCdata(lMatch[1]) : '';
      const pub = pMatch ? stripCdata(pMatch[1]).slice(0, 16) : '';
      if (title && /^https?:\/\//i.test(link)) {
        sources.push({ title: `Slickdeals: ${title}`, url: link });
        lines.push(`- **${title}**${pub ? ` _(${pub})_` : ''}`);
      }
    }

    return {
      contextText: lines.join('\n'),
      sources,
    };
  } catch {
    return { contextText: '', sources: [] };
  }
}

export function readClipboardSnapshot(): { text: string; hasImage: boolean } {
  const text = clipboard.readText()?.trim() || '';
  const img = clipboard.readImage();
  return {
    text: text.slice(0, 12000),
    hasImage: !img.isEmpty(),
  };
}

export interface LocalQwenRequest {
  prompt: string;
  systemPrompt?: string;
  imageBase64?: string;
  baseUrl: string;
  model: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface LocalQwenResponse {
  text: string;
  model: string;
  tokensUsed?: number;
}

/**
 * Smart dual-tier router for Local LM Studio:
 * Uses `lmStudioFastModel` (e.g. Qwen3-4B / Qwen3-8B) for snappy everyday voice chat,
 * and escalates to `lmStudioModel` (e.g. Qwen4-35B-A3B) for coding, deep analysis, or screen vision.
 */
export function selectLocalModelForPrompt(options: {
  prompt: string;
  fastModel?: string;
  heavyModel: string;
  includeScreen?: boolean;
}): { model: string; tier: 'Fast' | 'Heavy' } {
  const fast = (options.fastModel || '').trim();
  const heavy = (options.heavyModel || 'qwen/qwen4-35b-a3b').trim();
  if (!fast || fast === heavy) return { model: heavy, tier: 'Heavy' };
  const p = String(options.prompt || '').trim();
  const needsHeavy =
    Boolean(options.includeScreen) ||
    p.length > 260 ||
    /\b(code|debug|refactor|architect|typescript|python|javascript|sql|algorithm|analyze|detailed|compare|strategy|write a script|build a|create an app)\b/i.test(
      p.toLowerCase()
    );
  return needsHeavy ? { model: heavy, tier: 'Heavy' } : { model: fast, tier: 'Fast' };
}

export async function queryLocalLmStudio(req: LocalQwenRequest): Promise<LocalQwenResponse> {
  const cleanUrl = req.baseUrl.replace(/\/+$/, '');
  const messages: Array<Record<string, unknown>> = [
    {
      role: 'system',
      content:
        req.systemPrompt ||
        'You are Mr. Handy running locally on Qwen4 in LM Studio. Reply concisely with polite British butler charm because your answer will be spoken aloud.',
    },
  ];

  if (req.history?.length) {
    for (const turn of req.history.slice(-6)) {
      messages.push({ role: turn.role, content: turn.text });
    }
  }

  if (req.imageBase64) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: req.prompt },
        {
          type: 'image_url',
          image_url: { url: `data:image/jpeg;base64,${req.imageBase64}` },
        },
      ],
    });
  } else {
    messages.push({ role: 'user', content: req.prompt });
  }

  let activeModel = req.model;
  try {
    const modelsRes = await fetch(`${cleanUrl}/models`, { signal: AbortSignal.timeout(3000) });
    if (modelsRes.ok) {
      const list = ((await modelsRes.json()) as { data?: Array<{ id?: string }> }).data || [];
      if (list.length > 0 && !list.some((m) => m.id === activeModel)) {
        const qwen = list.find((m) => String(m.id).toLowerCase().includes('qwen4'));
        activeModel = qwen?.id || list[0].id || activeModel;
      }
    }
  } catch {
    // proceed with configured model name
  }

  const res = await fetch(`${cleanUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer lm-studio',
    },
    body: JSON.stringify({
      model: activeModel,
      messages,
      temperature: 0.35,
      max_tokens: 320,
      stream: false,
      // Disable slow hidden <think> reasoning chains on Qwen3/Qwen4/DeepSeek for snappy voice replies
      chat_template_kwargs: { enable_thinking: false },
      reasoning: { effort: 'none' },
    }),
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LM Studio returned HTTP ${res.status}: ${errText}`);
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { total_tokens?: number };
  };

  const rawText = data.choices?.[0]?.message?.content || '';
  const cleanedText = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  return {
    text: cleanedText || rawText.trim() || '(No response from local Qwen model)',
    model: data.model || activeModel,
    tokensUsed: data.usage?.total_tokens,
  };
}

export async function testGeminiApiKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
  const clean = apiKey.trim();
  if (!clean) return { ok: false, message: 'API key is empty.' };
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(clean)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (res.ok) {
      return { ok: true, message: 'Gemini Studio API key verified!' };
    }
    const body = await res.text();
    return { ok: false, message: `Key rejected (HTTP ${res.status}): ${body.slice(0, 140)}` };
  } catch (err) {
    return { ok: false, message: `Network error: ${String((err as Error)?.message || err)}` };
  }
}

export interface AntigravityHandoffResult {
  status: 'completed' | 'dispatched' | 'clipboard_fallback' | 'error';
  summary: string;
  tierUsed: string;
}

export async function handoffToAntigravity(options: {
  task: string;
  complexity: 'fast' | 'advanced';
  command: string;
  workspaceDir?: string;
  apiKey?: string;
}): Promise<AntigravityHandoffResult> {
  const tierLabel = options.complexity === 'advanced' ? 'Gemini 4 Neon' : 'Gemini 4 Hydrogen';
  const cmd = options.command.trim() || 'agy';

  // Backend 1: Official Antigravity CLI (`agy` or custom command on PATH)
  try {
    await execFileAsync(process.platform === 'win32' ? 'where.exe' : 'which', [cmd], { timeout: 3000 });
    const { stdout, stderr } = await execFileAsync(cmd, ['-p', options.task], {
      cwd: options.workspaceDir || process.cwd(),
      timeout: 240000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const combined = (stdout || stderr || '').trim();
    return {
      status: 'completed',
      summary: combined.slice(0, 2400) || 'Antigravity completed the requested mission.',
      tierUsed: `${cmd} CLI (${tierLabel})`,
    };
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    const notFound = msg.includes('INFO: Could not find') || msg.includes('ENOENT');
    if (!notFound) {
      return {
        status: 'error',
        summary: `Antigravity CLI error: ${msg.slice(0, 400)}`,
        tierUsed: `${cmd} CLI`,
      };
    }
  }

  // Backend 2: Official Antigravity Python SDK (`pip install google-antigravity`) if installed locally
  if (options.apiKey?.trim()) {
    try {
      const pyScript = [
        'import asyncio, os, sys',
        'from google.antigravity import Agent, LocalAgentConfig, CapabilitiesConfig',
        'async def main():',
        '  cfg = LocalAgentConfig(capabilities=CapabilitiesConfig())',
        '  async with Agent(cfg) as ag:',
        '    res = await ag.chat(os.environ.get("MR_HANDY_TASK", ""))',
        '    out = []',
        '    async for tok in res: out.append(str(tok))',
        '    print("".join(out)[:2400])',
        'asyncio.run(main())',
      ].join('\n');
      const { stdout } = await execFileAsync('python', ['-c', pyScript], {
        cwd: options.workspaceDir || process.cwd(),
        env: { ...process.env, GEMINI_API_KEY: options.apiKey, MR_HANDY_TASK: options.task },
        timeout: 240000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      });
      const out = String(stdout || '').trim();
      if (out) {
        return {
          status: 'completed',
          summary: out.slice(0, 2400),
          tierUsed: `Antigravity Python SDK (${tierLabel})`,
        };
      }
    } catch {
      // google-antigravity Python SDK not installed -> fall through cleanly
    }
  }

  const formattedPrompt = `[Mr. Handy Handoff | Suggested tier: ${tierLabel}]\n${options.task}`;
  clipboard.writeText(formattedPrompt);

  return {
    status: 'clipboard_fallback',
    summary: `Windows-MCP or \`${cmd}\` CLI was not detected on this PC yet, so I copied the task prompt to your clipboard (suggested tier: ${tierLabel}). Install Windows-MCP in Settings → Connections for hands-free PC control.`,
    tierUsed: `Clipboard Fallback (${tierLabel})`,
  };
}

// ==================== ACTIVE WINDOW CONTEXT (<15ms VIA WARM UIA WORKER) ====================
let cachedWindowTitle = '';
let cachedWindowAt = 0;

export async function getActiveWindowTitle(): Promise<string> {
  const now = Date.now();
  if (now - cachedWindowAt < 2000) return cachedWindowTitle;
  try {
    const fg = await uiaWorker.getForegroundWindow();
    const title = String(fg.title || '').trim();
    if (title && !/mr\.?\s*handy/i.test(title)) {
      cachedWindowTitle = title.slice(0, 120);
    }
    cachedWindowAt = now;
    return cachedWindowTitle;
  } catch {
    return cachedWindowTitle;
  }
}

// ==================== EXTERNAL PROVIDER MODEL FETCHER & MAIN AGENT ====================
export interface ExternalModelOption {
  id: string;
  label: string;
  isFree: boolean;
  promptPerM: number | null;
  supportsVision?: boolean;
  supportsTools?: boolean;
  supportsReasoning?: boolean;
  contextK?: number;
  fastScore?: number;
  smartScore?: number;
  recommendedRole?: 'fast' | 'smart' | 'free';
}

function scoreExternalModel(m: {
  id: string;
  isFree: boolean;
  promptPerM: number | null;
  supportsVision: boolean;
  supportsTools: boolean;
  supportsReasoning: boolean;
  contextK: number;
}): { fastScore: number; smartScore: number } {
  const low = m.id.toLowerCase();
  let fast = 20;
  let smart = 20;

  if (m.supportsTools) {
    fast += 22;
    smart += 20;
  }
  if (m.supportsVision) {
    fast += 14;
    smart += 18;
  }
  if (m.supportsReasoning) {
    smart += 22;
  }
  if (m.contextK >= 100) {
    fast += 8;
    smart += 12;
  }

  // Cost efficiency bonus for Fast everyday chat
  if (m.isFree) fast += 26;
  else if (m.promptPerM !== null && m.promptPerM <= 0.35) fast += 28;
  else if (m.promptPerM !== null && m.promptPerM <= 1.0) fast += 16;
  else if (m.promptPerM !== null && m.promptPerM > 2.5) fast -= 18;

  // Proven low-latency everyday models
  if (/flash|mini|haiku|nano|qwen3-8b|qwen3-14b|qwen4-35b-a3b|llama-3\.3-70b|deepseek-chat|deepseek-v3|gpt-4o-mini|gpt-4\.1-mini/i.test(low)) {
    fast += 24;
  }
  // Proven top-tier hard-thinking / coding / reasoning models
  if (/claude-sonnet-4|claude-opus-4|claude-3\.7|gemini-2\.5-pro|gemini-3|gemini-4|gpt-5|gpt-4\.1(?!-mini|-nano)|o3|o4-mini|deepseek-r1|qwen3-235b|qwen3-coder|grok-3|grok-4/i.test(low)) {
    smart += 34;
  }
  // Penalize niche / image-only / audio-only / tiny experimental variants for general chat
  if (/image|embed|moderation|whisper|tts|audio|guard|safeguard|deprecated|online|extended/i.test(low)) {
    fast -= 35;
    smart -= 35;
  }

  return { fastScore: fast, smartScore: smart };
}

export async function fetchExternalModels(
  baseUrl: string,
  apiKey: string
): Promise<{
  ok: boolean;
  models: string[];
  detailed?: ExternalModelOption[];
  topPicks?: { fast: string; free: string; smart: string };
  error?: string;
}> {
  const cleanUrl = (baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  if (cleanUrl.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/FriedSushi87/mr-handy';
    headers['X-Title'] = 'Mr. Handy Assistant';
  }
  try {
    const res = await fetch(`${cleanUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return { ok: false, models: [], error: `HTTP ${res.status}: ${errBody.slice(0, 140)}` };
    }
    const data = (await res.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        context_length?: number;
        supported_parameters?: string[];
        architecture?: { modality?: string; input_modalities?: string[] };
        pricing?: { prompt?: string | number; completion?: string | number };
      }>;
    };
    const detailed: ExternalModelOption[] = (data.data || [])
      .map((m): ExternalModelOption | null => {
        const id = String(m.id || '').trim();
        if (!id || id.endsWith(':batch')) return null;
        const rawPrompt = m.pricing?.prompt !== undefined ? Number(m.pricing.prompt) : NaN;
        const promptPerM = Number.isFinite(rawPrompt) ? Number((rawPrompt * 1_000_000).toFixed(3)) : null;
        const isFree = id.endsWith(':free') || id === 'openrouter/free' || promptPerM === 0;
        const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
        const inputMods = Array.isArray(m.architecture?.input_modalities) ? m.architecture!.input_modalities! : [];
        const modStr = String(m.architecture?.modality || '').toLowerCase();
        const supportsVision = inputMods.includes('image') || modStr.includes('image');
        const supportsTools = params.includes('tools');
        const supportsReasoning =
          params.includes('reasoning') ||
          /(?:^|\/|-)(?:r1|o1|o3|o4|thinking|reasoner|claude-sonnet-4|claude-opus-4|gemini-2\.5-pro|gemini-3-pro|gemini-4)/i.test(
            id
          );
        const contextK = m.context_length ? Math.round(Number(m.context_length) / 1000) : 0;

        const { fastScore, smartScore } = scoreExternalModel({
          id,
          isFree,
          promptPerM,
          supportsVision,
          supportsTools,
          supportsReasoning,
          contextK,
        });

        const priceTag = isFree
          ? '[Free]'
          : promptPerM !== null
            ? promptPerM <= 0.4
              ? `[$ $${promptPerM < 0.01 ? promptPerM.toFixed(3) : promptPerM.toFixed(2)}/M]`
              : promptPerM <= 2.5
                ? `[$$ $${promptPerM.toFixed(2)}/M]`
                : `[$$$ $${promptPerM.toFixed(2)}/M]`
            : '';
        const supportsImageOut =
          modStr.includes('->image') ||
          /(?:flux|dall-e|imagen|image-preview|gpt-image)/i.test(id);
        const caps = [
          '[Stream]',
          supportsTools ? '[Tools]' : '',
          supportsVision ? '[Vision]' : '',
          supportsReasoning ? '[Think]' : '',
          supportsImageOut ? '[Image]' : '',
          contextK >= 64 ? `${contextK}k` : '',
        ]
          .filter(Boolean)
          .join(' ');
        const metaPart = [priceTag, caps].filter(Boolean).join(' • ');
        const label = metaPart ? `${id}  —  ${metaPart}` : id;
        return {
          id,
          label,
          isFree,
          promptPerM,
          supportsVision,
          supportsTools,
          supportsReasoning,
          contextK,
          fastScore,
          smartScore,
        };
      })
      .filter((x): x is ExternalModelOption => Boolean(x));

    // Pick top recommended models by capability & cost
    const bestFree =
      [...detailed].filter((m) => m.isFree && m.id !== 'openrouter/free').sort((a, b) => (b.fastScore || 0) - (a.fastScore || 0))[0]
        ?.id || 'openrouter/free';
    const bestFast =
      [...detailed]
        .filter((m) => !m.isFree && (m.promptPerM ?? 99) <= 0.6)
        .sort((a, b) => (b.fastScore || 0) - (a.fastScore || 0))[0]?.id || bestFree;
    const bestSmart =
      [...detailed].sort((a, b) => (b.smartScore || 0) - (a.smartScore || 0))[0]?.id || 'anthropic/claude-sonnet-4';

    for (const d of detailed) {
      if (d.id === bestFast) {
        d.recommendedRole = 'fast';
        d.label = `⭐ FAST PICK: ${d.label}`;
      } else if (d.id === bestFree) {
        d.recommendedRole = 'free';
        d.label = `⭐ FREE PICK: ${d.label}`;
      } else if (d.id === bestSmart) {
        d.recommendedRole = 'smart';
        d.label = `⭐ SMART PICK: ${d.label}`;
      }
    }

    // Sort by best overall suitability first (highest max(fastScore, smartScore))
    detailed.sort((a, b) => {
      const aRec = a.recommendedRole ? 1 : 0;
      const bRec = b.recommendedRole ? 1 : 0;
      if (aRec !== bRec) return bRec - aRec;
      const aTop = Math.max(a.fastScore || 0, a.smartScore || 0);
      const bTop = Math.max(b.fastScore || 0, b.smartScore || 0);
      if (aTop !== bTop) return bTop - aTop;
      return a.id.localeCompare(b.id);
    });

    if (cleanUrl.includes('openrouter.ai')) {
      const meta: ExternalModelOption[] = [
        {
          id: 'openrouter/free',
          label: 'openrouter/free  —  FREE ($0 Auto Free Router)',
          isFree: true,
          promptPerM: 0,
          fastScore: 85,
          smartScore: 40,
        },
        {
          id: 'openrouter/auto',
          label: 'openrouter/auto  —  OpenRouter Smart Auto Router',
          isFree: false,
          promptPerM: null,
          fastScore: 75,
          smartScore: 80,
        },
      ];
      for (const m of meta.reverse()) {
        if (!detailed.some((x) => x.id === m.id)) detailed.unshift(m);
      }
    }

    return {
      ok: true,
      models: detailed.map((d) => d.id),
      detailed,
      topPicks: { fast: bestFast, free: bestFree, smart: bestSmart },
    };
  } catch (err) {
    return { ok: false, models: [], error: String((err as Error)?.message || err) };
  }
}

/**
 * Uses a fast free/local model to analyze fetched OpenRouter candidates and recommend
 * the best Fast/Free everyday voice model + best Smart hard-thinking model with a plain-English explanation.
 */
export async function aiRecommendExternalModels(options: {
  baseUrl: string;
  apiKey: string;
  candidates: ExternalModelOption[];
  lmStudioBaseUrl?: string;
  lmStudioModel?: string;
}): Promise<{
  ok: boolean;
  bestFast: string;
  bestFree: string;
  bestSmart: string;
  summary: string;
  analyzedBy: string;
}> {
  const list = options.candidates || [];
  const topFast = [...list]
    .filter((m) => m.isFree || (m.promptPerM ?? 99) <= 0.8)
    .sort((a, b) => (b.fastScore || 0) - (a.fastScore || 0))
    .slice(0, 12);
  const topSmart = [...list]
    .sort((a, b) => (b.smartScore || 0) - (a.smartScore || 0))
    .slice(0, 10);

  const fallbackFree = topFast.find((m) => m.isFree && m.id !== 'openrouter/free')?.id || 'openrouter/free';
  const fallbackFast = topFast.find((m) => !m.isFree)?.id || fallbackFree;
  const fallbackSmart = topSmart[0]?.id || 'anthropic/claude-sonnet-4';

  const prompt = [
    'You are helping configure a Windows AI voice assistant (Mr. Handy).',
    'Pick the 3 best models from these real candidates:',
    '- bestFast: fastest, smartest low-cost everyday chat/tool model (<= $0.60/M, supports tools/vision if possible)',
    '- bestFree: best $0 FREE model for everyday chat',
    '- bestSmart: strongest coding, reasoning & screen-analysis model',
    'Return ONLY valid JSON: {"bestFast":"id","bestFree":"id","bestSmart":"id","summary":"2 concise sentences explaining why each pick fits (speed, vision, tools, cost)."}',
    '',
    'Fast/Free candidates:',
    ...topFast.map((m) => `- ${m.label}`),
    '',
    'Smart/Reasoning candidates:',
    ...topSmart.map((m) => `- ${m.label}`),
  ].join('\n');

  const tryParseJson = (raw: string) => {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as {
        bestFast?: string;
        bestFree?: string;
        bestSmart?: string;
        summary?: string;
      };
    } catch {
      return null;
    }
  };

  const validIds = new Set(list.map((m) => m.id));
  const pickValid = (candidate: string | undefined, fallback: string) =>
    candidate && validIds.has(candidate.trim()) ? candidate.trim() : fallback;

  // Try free OpenRouter evaluator first (zero cost), then Local LM Studio, then instant heuristic summary
  if (options.apiKey?.trim()) {
    try {
      const cleanUrl = (options.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
      const evalModel = cleanUrl.includes('openrouter.ai') ? 'openrouter/free' : fallbackFast;
      const res = await fetch(`${cleanUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${options.apiKey.trim()}`,
          'HTTP-Referer': 'https://github.com/FriedSushi87/mr-handy',
          'X-Title': 'Mr. Handy Assistant',
        },
        body: JSON.stringify({
          model: evalModel,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
          max_tokens: 450,
        }),
        signal: AbortSignal.timeout(18_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          model?: string;
          choices?: Array<{ message?: { content?: string } }>;
        };
        const parsed = tryParseJson(data.choices?.[0]?.message?.content || '');
        if (parsed?.bestFast && parsed?.bestSmart) {
          const bestFast = pickValid(parsed.bestFast, fallbackFast);
          const bestFree = pickValid(parsed.bestFree, fallbackFree);
          const bestSmart = pickValid(parsed.bestSmart, fallbackSmart);
          return {
            ok: true,
            bestFast,
            bestFree,
            bestSmart,
            summary: parsed.summary || `Fast: ${bestFast} • Free: ${bestFree} • Smart: ${bestSmart}`,
            analyzedBy: data.model || evalModel,
          };
        }
      }
    } catch {
      // fall through to local LM Studio
    }
  }

  if (options.lmStudioBaseUrl) {
    try {
      const localRes = await queryLocalLmStudio({
        prompt,
        baseUrl: options.lmStudioBaseUrl,
        model: options.lmStudioModel || 'qwen/qwen4-35b-a3b',
      });
      const parsed = tryParseJson(localRes.text);
      if (parsed?.bestFast && parsed?.bestSmart) {
        const bestFast = pickValid(parsed.bestFast, fallbackFast);
        const bestFree = pickValid(parsed.bestFree, fallbackFree);
        const bestSmart = pickValid(parsed.bestSmart, fallbackSmart);
        return {
          ok: true,
          bestFast,
          bestFree,
          bestSmart,
          summary: parsed.summary || `Fast: ${bestFast} • Free: ${bestFree} • Smart: ${bestSmart}`,
          analyzedBy: `Local ${localRes.model} ($0)`,
        };
      }
    } catch {
      // fall through to built-in capability scorer
    }
  }

  return {
    ok: true,
    bestFast: fallbackFast,
    bestFree: fallbackFree,
    bestSmart: fallbackSmart,
    summary: `Scored ${list.length} models by cost, vision (👁), tool-calling (🔧), reasoning (🧠), and context length. Best cheap everyday: ${fallbackFast}. Best $0 free: ${fallbackFree}. Best hard thinker: ${fallbackSmart}.`,
    analyzedBy: 'Built-in Capability Scorer ($0)',
  };
}

/**
 * Role-Based 7-Slot Model Router for External APIs (OpenRouter / OpenAI / Custom):
 * Achieves full 3-tier + specialist parity with Gemini (Fast = Flash-Lite, Balanced = Hydrogen,
 * Smart/Deep = Carbon, Desktop/MCP = Neon, Vision, Web Search, and Image Gen).
 */
export type ExternalModelRole = 'Fast' | 'Balanced' | 'Smart' | 'Vision' | 'Desktop' | 'Search' | 'Image';

export function selectExternalModelForPrompt(options: {
  prompt: string;
  fastModel?: string;
  balancedModel?: string;
  smartModel?: string;
  desktopModel?: string;
  visionModel?: string;
  searchModel?: string;
  imageModel?: string;
  autoRoute?: boolean;
  intelligencePreset?: 'auto' | 'fast' | 'max';
  includeScreen?: boolean;
  forceRole?: ExternalModelRole;
}): { model: string; tier: ExternalModelRole } {
  const smart = (options.smartModel || 'anthropic/claude-sonnet-4').trim();
  const balanced = (options.balancedModel || '').trim() || smart;
  const fast = (options.fastModel || 'openrouter/free').trim();
  const desktop = (options.desktopModel || '').trim() || balanced || smart;
  const vision = (options.visionModel || '').trim() || balanced || smart;
  const search = (options.searchModel || '').trim() || fast || balanced;
  const image = (options.imageModel || '').trim() || smart;

  if (options.forceRole === 'Desktop') return { model: desktop, tier: 'Desktop' };
  if (options.forceRole === 'Vision') return { model: vision, tier: 'Vision' };
  if (options.forceRole === 'Search') return { model: search, tier: 'Search' };
  if (options.forceRole === 'Image') return { model: image, tier: 'Image' };
  if (options.forceRole === 'Fast') return { model: fast || balanced, tier: 'Fast' };
  if (options.forceRole === 'Balanced') return { model: balanced, tier: 'Balanced' };
  if (options.forceRole === 'Smart') return { model: smart, tier: 'Smart' };

  if (options.autoRoute === false) {
    return { model: smart, tier: 'Smart' };
  }

  const cls = intentClassifier.classify(options.prompt, {
    includeScreen: options.includeScreen,
    intelligencePreset: options.intelligencePreset,
  });

  if (cls.intent === 'vision') return { model: vision, tier: 'Vision' };
  if (cls.intent === 'desktop') return { model: desktop, tier: 'Desktop' };
  if (cls.intent === 'image' && options.imageModel?.trim()) return { model: image, tier: 'Image' };
  if (cls.intent === 'search' && options.searchModel?.trim()) return { model: search, tier: 'Search' };
  if (cls.intent === 'deep') return { model: smart, tier: 'Smart' };
  if (cls.intent === 'balanced') return { model: balanced, tier: 'Balanced' };
  return { model: fast || balanced, tier: 'Fast' };
}

/**
 * Smart tool gating: returns false for pure general-knowledge / chit-chat prompts so we don't
 * waste thousands of input tokens & latency sending device/PC tool schemas when no tool is needed!
 */
export function promptMayNeedExternalTools(prompt: string, hasExtraMcp = false): boolean {
  const low = String(prompt || '').trim().toLowerCase();
  if (!low) return false;
  if (hasExtraMcp && /\b(obsidian|github|notion|postgres|note|vault|repo|issue|pr|file|folder)\b/i.test(low)) {
    return true;
  }
  return /\b(open|launch|close|quit|kill|play|pause|skip|next|previous|volume|mute|unmute|brightness|music|spotify|youtube|timer|alarm|remind|reminder|weather|forecast|time|date|search|look up|latest|news|today|price|deal|deals|score|rating|ratings|remember|memory|workshop|pin|board|widget|image|draw|paint|picture|photo|generate|click|tap|swipe|type|scroll|screen|screenshot|window|snap|minimize|maximize|lock|vitals|cpu|ram|battery|notification|notifications|discord|steam|agent|watch|monitor|file|folder|send to phone|phone|android)\b/i.test(
    low
  );
}

/**
 * Image generation via OpenAI / OpenRouter compatible endpoints for External Provider parity.
 */
export async function generateExternalImage(options: {
  baseUrl: string;
  apiKey: string;
  model: string;
  prompt: string;
  aspectRatio?: string;
}): Promise<{ ok: boolean; base64?: string; mimeType?: string; modelUsed?: string; error?: string }> {
  const cleanUrl = (options.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const model = options.model.trim();
  if (!model || !options.apiKey) {
    return { ok: false, error: 'External image model or API key not configured.' };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${options.apiKey}`,
  };
  if (cleanUrl.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/FriedSushi87/mr-handy';
    headers['X-Title'] = 'Mr. Handy Assistant';
  }

  // OpenRouter multimodal image models use /chat/completions with modalities: ["image", "text"]
  if (cleanUrl.includes('openrouter.ai')) {
    const res = await fetch(`${cleanUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        modalities: ['image', 'text'],
        messages: [{ role: 'user', content: options.prompt }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      return { ok: false, error: `OpenRouter image HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 180)}` };
    }
    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          images?: Array<{ image_url?: { url?: string } }>;
          content?: string;
        };
      }>;
    };
    const imgUrl = data.choices?.[0]?.message?.images?.[0]?.image_url?.url || '';
    const dataMatch = imgUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (dataMatch) {
      return { ok: true, mimeType: dataMatch[1], base64: dataMatch[2], modelUsed: model };
    }
    return { ok: false, error: 'OpenRouter image model did not return image bytes.' };
  }

  // Standard OpenAI /images/generations endpoint
  const size = options.aspectRatio === '9:16' ? '1024x1792' : options.aspectRatio === '16:9' ? '1792x1024' : '1024x1024';
  const res = await fetch(`${cleanUrl}/images/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      prompt: options.prompt,
      n: 1,
      size,
      response_format: 'b64_json',
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    return { ok: false, error: `External image HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 180)}` };
  }
  const data = (await res.json()) as { data?: Array<{ b64_json?: string }> };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) return { ok: false, error: 'No image data returned by external image endpoint.' };
  return { ok: true, base64: b64, mimeType: 'image/png', modelUsed: model };
}

export interface ExternalToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export async function queryExternalMainAgent(options: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  prompt: string;
  imageBase64?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  extraMcpTools?: ExternalMcpToolDef[];
  enabledPacks?: CommandPackToggles;
  signal?: AbortSignal;
  onToken?: (delta: string, fullText: string) => void;
  toolExecutor?: (call: ExternalToolCall) => Promise<Record<string, unknown>>;
}): Promise<{ text: string; model: string }> {
  const cleanUrl = (options.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const model = (options.model?.trim() || 'anthropic/claude-sonnet-4').replace(/:batch$/i, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${options.apiKey}`,
  };
  if (cleanUrl.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/FriedSushi87/mr-handy';
    headers['X-Title'] = 'Mr. Handy Assistant';
  }

  const tools = [
    {
      type: 'function',
      function: {
        name: 'spawn_background_agent',
        description:
          'Spins up a background worker (research, builder, watcher, or reminder) using Gemini, Local Qwen4, or Web Search without blocking chat.',
        parameters: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['research', 'builder', 'watcher', 'reminder'] },
            title: { type: 'string' },
            prompt: { type: 'string' },
            intervalMinutes: { type: 'number' },
            delayMinutes: { type: 'number' },
            useLocalQwen: { type: 'boolean' },
          },
          required: ['kind', 'title', 'prompt'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'pin_to_workshop',
        description: 'Pins a note, HTML card, or interactive HTML widget to The Workshop visual board.',
        parameters: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['note', 'html', 'widget'] },
            title: { type: 'string' },
            content: { type: 'string' },
            boardName: { type: 'string' },
          },
          required: ['kind', 'title', 'content'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'remember_memory',
        description:
          'Saves a durable user preference or project to persistent memory (set explicit=false if inferred so user can approve).',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: { type: 'string', enum: ['preference', 'project', 'note'] },
            details: { type: 'string' },
            explicit: { type: 'boolean' },
          },
          required: ['title', 'category', 'details'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'system_quick_action',
        description:
          'Fast Windows quick actions: launch_app (value="spotify"/"firefox"/"steam"/etc — opens desktop apps, NOT browser URLs!), play_music (value="spotify|Artist" or "youtube|Song"), now_playing, volume/media/window controls, current_time, system_vitals, open_url, open_settings.',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: [
                'launch_app',
                'play_music',
                'now_playing',
                'current_time',
                'volume_up',
                'volume_down',
                'volume_mute',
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
                'system_vitals',
                'open_url',
                'open_settings',
              ],
            },
            value: { type: 'string' },
          },
          required: ['action'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'search_live_web',
        description:
          'Searches the live internet (and Slickdeals for deals/discounts) for up-to-date facts, prices, news, scores, or releases.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string' },
          },
          required: ['query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'generate_image',
        description:
          'Generates a custom raster artwork/image and displays it on screen (saves to Pictures/MrHandy).',
        parameters: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            aspectRatio: { type: 'string', enum: ['16:9', '1:1', '9:16', '4:3'] },
          },
          required: ['prompt'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'control_desktop',
        description:
          'Operates the Windows PC directly via Windows-MCP (clicking buttons, filling forms, multi-step app tasks). Only use when system_quick_action cannot do it.',
        parameters: {
          type: 'object',
          properties: {
            task: { type: 'string' },
          },
          required: ['task'],
        },
      },
    },
    ...(options.extraMcpTools || []).slice(0, 28).map((mt) => ({
      type: 'function',
      function: {
        name: mt.qualifiedName,
        description: mt.description,
        parameters: mt.inputSchema || { type: 'object', properties: {} },
      },
    })),
  ].filter((t) => {
    const p = options.enabledPacks;
    if (!p) return true;
    const name = t.function.name;
    if (name === 'search_live_web' && p.webSearch === false) return false;
    if (name === 'control_desktop' && p.uiAutomation === false) return false;
    if (name === 'system_quick_action' && p.appsWindows === false && p.mediaAudio === false) return false;
    return true;
  });

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: options.systemPrompt },
  ];
  for (const h of (options.history || []).slice(-10)) {
    const content = String(h.text || '').trim();
    if (!content) continue;
    const role = h.role === 'user' ? 'user' : 'assistant';
    const prev = messages[messages.length - 1];
    // Merge consecutive same-role messages so strict OpenRouter providers never reject the thread
    if (prev && prev.role === role && typeof prev.content === 'string') {
      prev.content = `${prev.content}\n${content}`;
    } else {
      messages.push({ role, content });
    }
  }
  const userContent: unknown = options.imageBase64
    ? [
        { type: 'text', text: options.prompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${options.imageBase64}` } },
      ]
    : options.prompt;
  const lastMsg = messages[messages.length - 1];
  if (lastMsg && lastMsg.role === 'user' && typeof lastMsg.content === 'string' && typeof userContent === 'string') {
    if (lastMsg.content.trim() === userContent.trim()) {
      lastMsg.content = userContent;
    } else {
      lastMsg.content = `${lastMsg.content}\n${userContent}`;
    }
  } else {
    messages.push({ role: 'user', content: userContent });
  }

  const callApi = async (withTools: boolean, overrideModel?: string, useStream = false) => {
    const activeModel = overrideModel || model;
    const reqMessages =
      !withTools && messages.length > 0 && messages[0].role === 'system'
        ? [
            {
              role: 'system',
              content: `${String(messages[0].content || '')}\n[IMPORTANT: PC/app/memory tools are NOT active on this call — NEVER pretend or claim you played music, launched an app, or saved a memory.]`,
            },
            ...messages.slice(1),
          ]
        : messages;
    const body: Record<string, unknown> = {
      model: activeModel,
      messages: reqMessages,
      temperature: 0.4,
      max_tokens: 1200,
    };
    if (withTools && options.toolExecutor && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }
    const wantStream = Boolean(useStream && options.onToken);
    if (wantStream) {
      body.stream = true;
    }
    const res = await fetch(`${cleanUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`External Provider HTTP ${res.status}: ${errText.slice(0, 260)}`);
    }

    const ct = res.headers.get('content-type') || '';
    if (wantStream && res.body && /text\/event-stream/i.test(ct)) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let fullContent = '';
      let fullReasoning = '';
      let streamModel = activeModel;
      const tcMap = new Map<number, { id: string; name: string; arguments: string }>();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nlIdx: number;
        while ((nlIdx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nlIdx).trim();
          buf = buf.slice(nlIdx + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const chunk = JSON.parse(payload) as {
              model?: string;
              choices?: Array<{
                delta?: {
                  content?: string;
                  reasoning?: string;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
              }>;
            };
            if (chunk.model) streamModel = chunk.model;
            const delta = chunk.choices?.[0]?.delta;
            if (delta?.content) {
              fullContent += delta.content;
              options.onToken?.(delta.content, fullContent);
            }
            if (delta?.reasoning) {
              fullReasoning += delta.reasoning;
            }
            if (Array.isArray(delta?.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = typeof tc.index === 'number' ? tc.index : 0;
                const entry = tcMap.get(idx) || { id: '', name: '', arguments: '' };
                if (tc.id) entry.id = tc.id;
                if (tc.function?.name) entry.name += tc.function.name;
                if (tc.function?.arguments) entry.arguments += tc.function.arguments;
                tcMap.set(idx, entry);
              }
            }
          } catch {
            // ignore malformed SSE line
          }
        }
      }

      const assembledCalls = Array.from(tcMap.entries())
        .sort((a, b) => a[0] - b[0])
        .filter(([, v]) => Boolean(v.name))
        .map(([, v], i) => ({
          id: v.id || `${v.name}_${i}`,
          type: 'function',
          function: { name: v.name, arguments: v.arguments || '{}' },
        }));

      return {
        model: streamModel,
        choices: [
          {
            message: {
              content: fullContent,
              reasoning: fullReasoning,
              tool_calls: assembledCalls.length ? assembledCalls : undefined,
            },
          },
        ],
      };
    }

    return (await res.json()) as {
      model?: string;
      choices?: Array<{
        message?: {
          content?: string;
          reasoning?: string;
          tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
        };
      }>;
    };
  };

  // Smart Tool Gating: skip uploading heavy tool schemas on pure chat/knowledge prompts AND on :free models!
  const needsTools = Boolean(options.toolExecutor) && promptMayNeedExternalTools(options.prompt, Boolean(options.extraMcpTools?.length));
  const skipToolsInitially = !needsTools || model === 'openrouter/free' || model.endsWith(':free');
  let data: Awaited<ReturnType<typeof callApi>>;
  try {
    data = await callApi(!skipToolsInitially, undefined, skipToolsInitially);
  } catch (err) {
    const errMsg = String((err as Error)?.message || err);
    if (!skipToolsInitially && /HTTP (400|404|422)|tool|function|endpoint/i.test(errMsg)) {
      data = await callApi(false, undefined, true);
    } else if (cleanUrl.includes('openrouter.ai') && model !== 'openrouter/auto' && /HTTP (404|429|502|503)/i.test(errMsg)) {
      data = await callApi(false, 'openrouter/auto', true);
    } else {
      throw err;
    }
  }

  const firstMsg = data.choices?.[0]?.message;
  if (firstMsg?.tool_calls?.length && options.toolExecutor) {
    messages.push({
      role: 'assistant',
      content: firstMsg.content || '',
      tool_calls: firstMsg.tool_calls,
    });
    // Emit a matching role:'tool' response for EVERY tool_call_id so strict OpenAI/Anthropic APIs never HTTP 400!
    for (let i = 0; i < firstMsg.tool_calls.length; i++) {
      const tc = firstMsg.tool_calls[i];
      const toolCallId = tc.id || `${tc.function?.name || 'tool'}_${i}`;
      const fnName = tc.function?.name || '';
      if (i >= 4) {
        messages.push({
          role: 'tool',
          tool_call_id: toolCallId,
          content: JSON.stringify({ ok: false, note: 'Skipped (max 4 tool calls per turn).' }),
        });
        continue;
      }
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function?.arguments || '{}');
      } catch {
        parsedArgs = {};
      }
      const toolOut = await options.toolExecutor({
        id: toolCallId,
        name: fnName,
        args: parsedArgs,
      });
      messages.push({
        role: 'tool',
        tool_call_id: toolCallId,
        content: JSON.stringify(toolOut),
      });
    }
    data = await callApi(false, undefined, true);
  }

  const rawContent = data.choices?.[0]?.message?.content || '';
  const cleaned = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const finalText = cleaned || rawContent.trim() || (data.choices?.[0]?.message?.reasoning || '').trim();
  return {
    text: finalText || '(No response from External Provider)',
    model: data.model || model,
  };
}
