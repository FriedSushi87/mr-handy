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
