import { clipboard, desktopCapturer, screen } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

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
      max_tokens: 512,
      stream: false,
    }),
    signal: AbortSignal.timeout(120000),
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
}): Promise<AntigravityHandoffResult> {
  const tierLabel = options.complexity === 'advanced' ? 'Gemini 4 Neon' : 'Gemini 4 Hydrogen';
  const cmd = options.command.trim() || 'agy';

  try {
    await execFileAsync('where.exe', [cmd], { timeout: 3000 });
    const { stdout, stderr } = await execFileAsync(cmd, ['-p', options.task], {
      cwd: options.workspaceDir || process.cwd(),
      timeout: 180000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const combined = (stdout || stderr || '').trim();
    return {
      status: 'completed',
      summary: combined.slice(0, 1800) || 'Antigravity completed the requested task.',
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

  const formattedPrompt = `[Mr. Handy Handoff | Suggested tier: ${tierLabel}]\n${options.task}`;
  clipboard.writeText(formattedPrompt);

  return {
    status: 'clipboard_fallback',
    summary: `Windows-MCP or \`${cmd}\` CLI was not detected on this PC yet, so I copied the task prompt to your clipboard (suggested tier: ${tierLabel}). Install Windows-MCP in Settings → Connections for hands-free PC control.`,
    tierUsed: `Clipboard Fallback (${tierLabel})`,
  };
}
