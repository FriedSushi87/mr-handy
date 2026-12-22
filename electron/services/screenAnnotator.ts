import { capturePrimaryScreen } from './router';
import { ScreenAnnotationItem } from './overlayManager';

export interface AnnotateScreenResult {
  summary: string;
  annotations: ScreenAnnotationItem[];
  displayLabel: string;
  displayBounds: { x: number; y: number; width: number; height: number };
  screenshotDataUrl: string;
  modelUsed: string;
}

async function loadGenAI() {
  return (Function('return import("@google/genai")')() as Promise<{
    GoogleGenAI: new (opts: Record<string, unknown>) => {
      models: {
        generateContent: (opts: Record<string, unknown>) => Promise<{
          text?: string;
        }>;
      };
    };
  }>);
}

/**
 * Vision-grounded Screen Co-Pilot: captures the active monitor (after clearing any existing overlay),
 * asks Gemini 4 Neon/Hydrogen with low-thinking structured JSON for 0..1000 normalized boxes/rings/arrows,
 * and returns validated ScreenAnnotationItem[] ready for the click-through overlay.
 */
export async function locateScreenAnnotations(options: {
  apiKey: string;
  instruction: string;
  monitorMode?: string;
  clearOverlayFirst?: () => Promise<void>;
}): Promise<AnnotateScreenResult> {
  if (options.clearOverlayFirst) {
    await options.clearOverlayFirst().catch(() => {});
    await new Promise((r) => setTimeout(r, 70));
  }

  const shot = await capturePrimaryScreen(1280, 720, options.monitorMode || 'cursor');
  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { timeout: 30_000 },
  });

  const modelsToTry = ['gemini-4-neon', 'gemini-4-hydrogen'];
  let rawText = '';
  let modelUsed = modelsToTry[0];
  let lastErr: unknown = null;

  const prompt = `Look carefully at this screenshot of the user's Windows monitor.
User request: "${options.instruction}"

Locate the exact UI element(s), button(s), menu(s), text, or area(s) on the screen that answer the request.
Return ONLY valid JSON (no markdown fences) in this exact schema:
{
  "summary": "Brief 1-sentence British butler explanation of what is highlighted",
  "annotations": [
    {
      "kind": "box" or "ring" or "arrow",
      "x": 0-1000 (left edge for box, center X for ring/arrow),
      "y": 0-1000 (top edge for box, center Y for ring/arrow),
      "w": 0-1000 (width for box; omit for ring/arrow),
      "h": 0-1000 (height for box; omit for ring/arrow),
      "label": "Short clear callout label (e.g. '1. Click Settings')",
      "color": "#3be8b0" or "#ffbe4f" or "#5ec2ff"
    }
  ]
}

Rules:
- Coordinates MUST be normalized integers from 0 to 1000 where (0,0) is top-left and (1000,1000) is bottom-right of the screenshot.
- Return 1 to 4 crisp, accurate highlights (prefer "box" for buttons/panels/inputs, "ring" for small icons, "arrow" to point at a specific edge/menu item).
- If the requested element is NOT visible on screen, return an empty annotations array [] and explain honestly in summary.`;

  for (const m of modelsToTry) {
    try {
      const res = await ai.models.generateContent({
        model: m,
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'image/jpeg', data: shot.base64Jpeg } },
            ],
          },
        ],
        config: {
          thinkingConfig: { thinkingLevel: 'low' },
          responseMimeType: 'application/json',
        },
      });
      rawText = (res.text || '').trim();
      modelUsed = m;
      if (rawText) break;
    } catch (err) {
      lastErr = err;
      const msg = String((err as Error)?.message || err);
      // Do not waste another 30s retrying a 2nd model on auth, billing, or quota errors
      if (/401|403|429|quota|billing|api key|invalid_argument/i.test(msg)) {
        break;
      }
    }
  }

  if (!rawText) {
    throw new Error(`Screen annotator failed: ${String((lastErr as Error)?.message || lastErr || 'empty response')}`);
  }

  let parsed: { summary?: string; annotations?: Array<Record<string, unknown>> } = {};
  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
  } catch {
    throw new Error('Could not parse screen highlight coordinates from Gemini.');
  }

  const annotations: ScreenAnnotationItem[] = [];
  if (Array.isArray(parsed.annotations)) {
    for (const a of parsed.annotations.slice(0, 5)) {
      if (!a || typeof a !== 'object') continue;
      const nx = Number(a.x);
      const ny = Number(a.y);
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) continue;
      const x = Math.max(0, Math.min(1000, Math.round(nx)));
      const y = Math.max(0, Math.min(1000, Math.round(ny)));
      const kind: ScreenAnnotationItem['kind'] =
        a.kind === 'box' ? 'box' : a.kind === 'arrow' ? 'arrow' : 'ring';
      const nw = a.w !== undefined ? Number(a.w) : NaN;
      const nh = a.h !== undefined ? Number(a.h) : NaN;
      const w = Number.isFinite(nw) ? Math.max(8, Math.min(1000 - x, Math.round(nw))) : undefined;
      const h = Number.isFinite(nh) ? Math.max(8, Math.min(1000 - y, Math.round(nh))) : undefined;
      annotations.push({
        kind,
        x,
        y,
        w,
        h,
        label: a.label ? String(a.label).slice(0, 60) : undefined,
        color: typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#3be8b0',
      });
    }
  }

  return {
    summary: (
      parsed.summary ||
      (annotations.length ? 'Highlighted on your screen.' : 'Could not find that element on screen.')
    ).trim(),
    annotations,
    displayLabel: shot.displayLabel,
    displayBounds: shot.displayBounds,
    screenshotDataUrl: shot.dataUrl,
    modelUsed,
  };
}
