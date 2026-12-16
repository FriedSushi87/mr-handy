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
 * Vision-grounded Screen Co-Pilot: captures the active monitor, asks Gemini 4 Neon/Hydrogen
 * for exact 0..1000 normalized bounding boxes or target rings matching the user's request,
 * and returns clean ScreenAnnotationItem[] ready to render on the click-through overlay.
 */
export async function locateScreenAnnotations(options: {
  apiKey: string;
  instruction: string;
  monitorMode?: string;
}): Promise<AnnotateScreenResult> {
  const shot = await capturePrimaryScreen(1280, 720, options.monitorMode || 'cursor');
  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { timeout: 45_000 },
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
      "kind": "box" or "ring",
      "x": 0-1000 (left edge for box, center X for ring),
      "y": 0-1000 (top edge for box, center Y for ring),
      "w": 0-1000 (width for box; omit for ring),
      "h": 0-1000 (height for box; omit for ring),
      "label": "Short clear callout label (e.g. '1. Click Settings')",
      "color": "#3be8b0" or "#ffbe4f" or "#5ec2ff"
    }
  ]
}

Rules:
- Coordinates MUST be normalized integers from 0 to 1000 where (0,0) is top-left and (1000,1000) is bottom-right of the screenshot.
- Return 1 to 4 crisp, accurate highlights (prefer "box" for buttons/panels/inputs and "ring" for small icons).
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
          responseMimeType: 'application/json',
        },
      });
      rawText = (res.text || '').trim();
      modelUsed = m;
      if (rawText) break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!rawText) {
    throw new Error(`Screen annotator failed: ${String((lastErr as Error)?.message || lastErr || 'empty response')}`);
  }

  let parsed: { summary?: string; annotations?: ScreenAnnotationItem[] } = {};
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('Could not parse screen highlight coordinates from Gemini.');
  }

  const annotations: ScreenAnnotationItem[] = Array.isArray(parsed.annotations)
    ? parsed.annotations
        .filter((a) => a && typeof a.x === 'number' && typeof a.y === 'number')
        .slice(0, 5)
        .map((a) => ({
          kind: a.kind === 'box' ? 'box' : 'ring',
          x: Math.max(0, Math.min(1000, Math.round(a.x))),
          y: Math.max(0, Math.min(1000, Math.round(a.y))),
          w: typeof a.w === 'number' ? Math.max(0, Math.min(1000, Math.round(a.w))) : undefined,
          h: typeof a.h === 'number' ? Math.max(0, Math.min(1000, Math.round(a.h))) : undefined,
          label: a.label ? String(a.label).slice(0, 60) : undefined,
          color: typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#3be8b0',
        }))
    : [];

  return {
    summary: (parsed.summary || (annotations.length ? 'Highlighted on your screen.' : 'Could not find that element on screen.')).trim(),
    annotations,
    displayLabel: shot.displayLabel,
    displayBounds: shot.displayBounds,
    screenshotDataUrl: shot.dataUrl,
    modelUsed,
  };
}
