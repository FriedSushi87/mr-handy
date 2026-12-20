import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface GeneratedImageResult {
  dataUrl: string;
  filePath: string;
  modelUsed: string;
  mimeType: string;
  note?: string;
}

export interface WebSearchResult {
  answer: string;
  sources: Array<{ title: string; url: string }>;
  modelUsed: string;
}

export interface DeepThinkResult {
  answer: string;
  modelUsed: string;
}

async function loadGenAI() {
  return (Function('return import("@google/genai")')() as Promise<{
    GoogleGenAI: new (opts: Record<string, unknown>) => {
      interactions: {
        create: (opts: Record<string, unknown>) => Promise<{
          output_text?: string | null;
          output_image?: { data?: string; mime_type?: string } | null;
          steps?: Array<{
            type?: string;
            content?: Array<{ type?: string; data?: string; mime_type?: string; text?: string }>;
          }>;
        }>;
      };
      models: {
        generateContent: (opts: Record<string, unknown>) => Promise<{
          text?: string;
          candidates?: Array<{
            content?: {
              parts?: Array<{ inlineData?: { data?: string; mimeType?: string }; text?: string }>;
            };
            groundingMetadata?: {
              groundingChunks?: Array<{ web?: { title?: string; uri?: string } }>;
            };
          }>;
        }>;
      };
    };
  }>);
}

/**
 * Generates a real custom raster image using Google's Nano Banana models!
 * Tries Nano Banana 2.1 (or Nano Banana 3 if preferHighPrecision), with clean fallback to Nano Banana 2 Lite.
 */
export async function generateCustomImage(options: {
  apiKey: string;
  prompt: string;
  aspectRatio?: string;
  preferHighPrecision?: boolean;
  saveDir?: string;
}): Promise<GeneratedImageResult> {
  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { apiVersion: 'v1beta', timeout: 120_000 },
  });

  const modelChain = options.preferHighPrecision
    ? ['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image']
    : ['gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'];

  const validRatios = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']);
  const aspectRatio = validRatios.has(options.aspectRatio || '') ? options.aspectRatio : '1:1';

  let lastError = 'No image model succeeded';

  for (const model of modelChain) {
    try {
      const interaction = await ai.interactions.create({
        model,
        input: options.prompt,
        response_modalities: ['text', 'image'],
        response_format: {
          type: 'image',
          aspect_ratio: aspectRatio,
        },
      });

      let imgData = interaction.output_image?.data || '';
      let mimeType = interaction.output_image?.mime_type || 'image/png';

      // Also check steps array just in case
      if (!imgData && Array.isArray(interaction.steps)) {
        for (const step of interaction.steps) {
          for (const item of step.content || []) {
            if (item.type === 'image' && item.data) {
              imgData = item.data;
              mimeType = item.mime_type || 'image/png';
            }
          }
        }
      }

      if (imgData) {
        const outDir = options.saveDir?.trim() || path.join(os.homedir(), 'Pictures', 'MrHandy');
        fs.mkdirSync(outDir, { recursive: true });
        const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filePath = path.join(outDir, `mr-handy-${stamp}.${ext}`);
        fs.writeFileSync(filePath, Buffer.from(imgData, 'base64'));

        return {
          dataUrl: `data:${mimeType};base64,${imgData}`,
          filePath,
          modelUsed: model,
          mimeType,
          note: interaction.output_text || undefined,
        };
      }
      lastError = `${model} returned no image data`;
    } catch (err) {
      lastError = `${model}: ${String((err as Error)?.message || err)}`;
    }
  }

  throw new Error(`Image generation failed across Nano Banana models. Last error: ${lastError}`);
}

/**
 * Live Web Search powered by Gemini 4 Hydrogen + Google Search Grounding
 */
export async function searchLiveWeb(options: {
  apiKey: string;
  query: string;
}): Promise<WebSearchResult> {
  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({ apiKey: options.apiKey });

  const model = 'gemini-4-hydrogen';
  const res = await ai.models.generateContent({
    model,
    contents: `Search the live web and give a clear, accurate, concise answer (prefer crisp bullet points or a compact list) to: ${options.query}`,
    config: {
      thinkingConfig: { thinkingLevel: 'low' },
      tools: [{ googleSearch: {} }],
    },
  });

  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sources: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  for (const ch of chunks) {
    const uri = ch?.web?.uri;
    const title = ch?.web?.title || uri || 'Source';
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title, url: uri });
    }
  }

  return {
    answer: (res.text || 'No web search results found.').trim(),
    sources: sources.slice(0, 5),
    modelUsed: model,
  };
}

export async function askExternalOpenAiCompatible(options: {
  baseUrl: string;
  apiKey: string;
  model: string;
  question: string;
  imageBase64?: string;
  clipboardText?: string;
}): Promise<DeepThinkResult> {
  const cleanUrl = (options.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const textPrompt = options.clipboardText
    ? `${options.question}\n\n[User Clipboard Context]:\n${options.clipboardText}`
    : options.question;

  const userContent: unknown = options.imageBase64
    ? [
        { type: 'text', text: textPrompt },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${options.imageBase64}` } },
      ]
    : textPrompt;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${options.apiKey}`,
  };
  if (cleanUrl.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/FriedSushi87/mr-handy';
    headers['X-Title'] = 'Mr. Handy Desktop Butler';
  }

  const res = await fetch(`${cleanUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: options.model || 'anthropic/claude-sonnet-4',
      messages: [
        {
          role: 'system',
          content:
            'You are Mr. Handy’s deep reasoning specialist engine. Return a clear, accurate, well-structured answer with a crisp executive takeaway at the top.',
        },
        { role: 'user', content: userContent },
      ],
      temperature: 0.4,
    }),
    signal: AbortSignal.timeout(90_000),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`External provider HTTP ${res.status}: ${errBody.slice(0, 260)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    model?: string;
  };
  const answer = (data?.choices?.[0]?.message?.content || '').trim();
  if (!answer) throw new Error('External provider returned an empty response.');
  return {
    answer,
    modelUsed: `${data?.model || options.model} (External • Untested)`,
  };
}

/**
 * Escalates hard reasoning, math, code architecture, or deep-dive questions upward
 * to Google's frontier models (gemini-4-carbon / gemini-4-neon) or an optional external OpenRouter/OpenAI provider.
 */
export async function askDeepThinker(options: {
  apiKey: string;
  question: string;
  model?: 'gemini-4-carbon' | 'gemini-4-neon' | 'external';
  imageBase64?: string;
  clipboardText?: string;
  externalConfig?: {
    provider: string;
    baseUrl: string;
    apiKey: string;
    model: string;
  };
}): Promise<DeepThinkResult> {
  if (
    options.model === 'external' &&
    options.externalConfig &&
    options.externalConfig.provider !== 'none' &&
    options.externalConfig.apiKey
  ) {
    return askExternalOpenAiCompatible({
      baseUrl: options.externalConfig.baseUrl,
      apiKey: options.externalConfig.apiKey,
      model: options.externalConfig.model,
      question: options.question,
      imageBase64: options.imageBase64,
      clipboardText: options.clipboardText,
    });
  }

  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({ apiKey: options.apiKey });

  const primaryModel = options.model === 'gemini-4-neon' ? 'gemini-4-neon' : 'gemini-4-carbon';
  const fallbackModel = primaryModel === 'gemini-4-carbon' ? 'gemini-4-neon' : 'gemini-4-carbon';

  const parts: Array<Record<string, unknown>> = [
    {
      text: options.clipboardText
        ? `${options.question}\n\n[User Clipboard Context]:\n${options.clipboardText}`
        : options.question,
    },
  ];

  if (options.imageBase64) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: options.imageBase64,
      },
    });
  }

  let lastErr = '';
  for (const model of [primaryModel, fallbackModel]) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction:
            'You are Mr. Handy’s deep reasoning specialist engine. Think carefully and thoroughly, verify edge cases, and return a clear, accurate, well-structured answer (with a crisp executive takeaway at the top so the voice assistant can summarize it cleanly out loud).',
        },
      });
      return {
        answer: (res.text || 'No response from deep thinker model.').trim(),
        modelUsed: model,
      };
    } catch (err) {
      lastErr = `${model}: ${String((err as Error)?.message || err)}`;
    }
  }

  throw new Error(`Deep Thinker escalation failed. ${lastErr}`);
}
