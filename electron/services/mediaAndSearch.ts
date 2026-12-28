import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { intentClassifier } from './intentClassifier';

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

export interface ExternalImageConfig {
  baseUrl: string;
  apiKey: string;
  model?: string;
}

/**
 * Generates an image via OpenRouter (modalities: ['image','text']) or OpenAI (/images/generations)
 * and saves it to Pictures/MrHandy, returning the exact same GeneratedImageResult shape.
 */
export async function generateImageViaExternal(options: {
  prompt: string;
  aspectRatio?: string;
  saveDir?: string;
  externalConfig: ExternalImageConfig;
}): Promise<GeneratedImageResult> {
  const cleanUrl = (options.externalConfig.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const apiKey = options.externalConfig.apiKey?.trim();
  if (!apiKey) throw new Error('External API key is required for external image generation.');

  const saveImage = (b64: string, mimeType: string, modelUsed: string, note?: string): GeneratedImageResult => {
    const outDir = options.saveDir?.trim() || path.join(os.homedir(), 'Pictures', 'MrHandy');
    fs.mkdirSync(outDir, { recursive: true });
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
    const stamp = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${Math.random().toString(36).slice(2, 6)}`;
    const filePath = path.join(outDir, `mr-handy-${stamp}.${ext}`);
    fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
    return {
      dataUrl: `data:${mimeType};base64,${b64}`,
      filePath,
      modelUsed,
      mimeType,
      note,
    };
  };

  if (cleanUrl.includes('api.openai.com')) {
    const res = await fetch(`${cleanUrl}/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: options.externalConfig.model || 'gpt-image-1',
        prompt: options.prompt,
        size: options.aspectRatio === '16:9' ? '1536x1024' : '1024x1024',
        response_format: 'b64_json',
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`OpenAI Image HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`);
    const data = (await res.json()) as { data?: Array<{ b64_json?: string }> };
    const b64 = data.data?.[0]?.b64_json;
    if (!b64) throw new Error('OpenAI returned no image data.');
    return saveImage(b64, 'image/png', options.externalConfig.model || 'gpt-image-1');
  }

  const candidates = Array.from(
    new Set(
      [
        options.externalConfig.model,
        'google/gemini-2.5-flash-image-preview',
        'black-forest-labs/flux.2-pro',
        'openai/gpt-5-image-mini',
      ].filter(Boolean) as string[]
    )
  );

  let lastErr = 'No OpenRouter image model succeeded';
  for (const model of candidates) {
    try {
      const res = await fetch(`${cleanUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://github.com/FriedSushi87/mr-handy',
          'X-Title': 'Mr. Handy Assistant',
        },
        body: JSON.stringify({
          model,
          modalities: ['image', 'text'],
          messages: [
            {
              role: 'user',
              content: `Generate a high-quality image (${options.aspectRatio || '16:9'}): ${options.prompt}`,
            },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) {
        lastErr = `${model} HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`;
        continue;
      }
      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{
          message?: {
            content?: string;
            images?: Array<{ image_url?: { url?: string }; url?: string }>;
          };
        }>;
      };
      const msg = data.choices?.[0]?.message;
      const imgUrl = msg?.images?.[0]?.image_url?.url || msg?.images?.[0]?.url || '';
      const dataMatch = imgUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (dataMatch) {
        return saveImage(dataMatch[2], dataMatch[1], `OpenRouter • ${data.model || model}`, msg?.content);
      }
      if (/^https?:\/\//i.test(imgUrl)) {
        const imgRes = await fetch(imgUrl, { signal: AbortSignal.timeout(20_000) });
        if (imgRes.ok) {
          const mime = imgRes.headers.get('content-type') || 'image/png';
          const buf = Buffer.from(await imgRes.arrayBuffer());
          return saveImage(buf.toString('base64'), mime, `OpenRouter • ${data.model || model}`, msg?.content);
        }
      }
      lastErr = `${model} returned no image payload`;
    } catch (err) {
      lastErr = `${model}: ${String((err as Error)?.message || err)}`;
    }
  }
  throw new Error(`External image generation failed. ${lastErr}`);
}

/**
 * Generates a real custom raster image using Google's Nano Banana models (with automatic
 * OpenRouter/OpenAI image fallback if Gemini credits are depleted or no Gemini key is set).
 */
export async function generateCustomImage(options: {
  apiKey: string;
  prompt: string;
  aspectRatio?: string;
  preferHighPrecision?: boolean;
  saveDir?: string;
  externalConfig?: ExternalImageConfig;
}): Promise<GeneratedImageResult> {
  if (!options.apiKey?.trim() && options.externalConfig?.apiKey?.trim()) {
    return generateImageViaExternal({
      prompt: options.prompt,
      aspectRatio: options.aspectRatio,
      saveDir: options.saveDir,
      externalConfig: options.externalConfig,
    });
  }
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
        const stamp = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${Math.random().toString(36).slice(2, 6)}`;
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

  if (options.externalConfig?.apiKey?.trim()) {
    try {
      return await generateImageViaExternal({
        prompt: options.prompt,
        aspectRatio: options.aspectRatio,
        saveDir: options.saveDir,
        externalConfig: options.externalConfig,
      });
    } catch (extErr) {
      lastError = `${lastError} | External fallback: ${String((extErr as Error)?.message || extErr)}`;
    }
  }

  throw new Error(`Image generation failed across Nano Banana models. Last error: ${lastError}`);
}

import { searchDuckDuckGoFree, searchSlickdealsFree } from './router';

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate rain showers',
  82: 'Heavy rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm',
};

/**
 * Ultra-fast (<350ms, $0) live weather via Open-Meteo Geocoding + 7-Day & Hourly Forecast API (no API key required).
 * Returns current conditions, next 12h hourly rain/temp breakdown, and full 7-day forecast with exact dates,
 * highs/lows, wind, and precipitation probability so outdoor questions (biking, kayaking, tomorrow, specific dates)
 * succeed in 1 single turn with zero DuckDuckGo SEO fallback.
 */
export async function fetchInstantWeather(location: string, units = '°F / mph'): Promise<WebSearchResult | null> {
  const cleanLoc = location.replace(/[?!.,]+$/g, '').trim();
  if (!cleanLoc || cleanLoc.length < 2) return null;
  const preferMetric = /°c|celsius|km\/h|metric/i.test(String(units || ''));

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanLoc)}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(4000) });
    if (!geoRes.ok) return null;
    const geo = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };
    const place = geo.results?.[0];
    if (!place) return null;

    const wxUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation` +
      `&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max` +
      `&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&forecast_days=7`;
    const wxRes = await fetch(wxUrl, { signal: AbortSignal.timeout(4500) });
    if (!wxRes.ok) return null;
    const wx = (await wxRes.json()) as {
      current?: {
        time?: string;
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
        precipitation?: number;
      };
      hourly?: {
        time?: string[];
        temperature_2m?: number[];
        precipitation_probability?: number[];
        weather_code?: number[];
        wind_speed_10m?: number[];
      };
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
        precipitation_sum?: number[];
        wind_speed_10m_max?: number[];
      };
    };
    const cur = wx.current;
    if (!cur || typeof cur.temperature_2m !== 'number') return null;

    const fmtTemp = (f: number) => {
      const rF = Math.round(f);
      const rC = Math.round(((f - 32) * 5) / 9);
      return preferMetric ? `${rC}°C` : `${rF}°F`;
    };
    const fmtWind = (mph: number) =>
      preferMetric ? `${Math.round(mph * 1.60934)} km/h` : `${Math.round(mph)} mph`;

    const tempF = Math.round(cur.temperature_2m);
    const tempC = Math.round(((cur.temperature_2m - 32) * 5) / 9);
    const feelsF = typeof cur.apparent_temperature === 'number' ? Math.round(cur.apparent_temperature) : tempF;
    const feelsC = Math.round(((feelsF - 32) * 5) / 9);
    const hum = typeof cur.relative_humidity_2m === 'number' ? Math.round(cur.relative_humidity_2m) : null;
    const windMph = typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m) : null;
    const cond = WMO_WEATHER_LABELS[Number(cur.weather_code ?? -1)] || 'Clear';

    const placeLabel = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
    const lines = [
      `**Weather Forecast — ${placeLabel}**`,
      preferMetric
        ? `- **Now:** ${tempC}°C (${tempF}°F)${feelsC !== tempC ? `, feels like ${feelsC}°C` : ''} • ${cond}`
        : `- **Now:** ${tempF}°F (${tempC}°C)${feelsF !== tempF ? `, feels like ${feelsF}°F` : ''} • ${cond}`,
    ];
    const nowExtras: string[] = [];
    if (hum !== null) nowExtras.push(`Humidity ${hum}%`);
    if (windMph !== null) nowExtras.push(`Wind ${fmtWind(windMph)}`);
    if (nowExtras.length) lines.push(`- **Details:** ${nowExtras.join(' • ')}`);

    // 7-Day Daily Forecast with exact date + weekday + rain probability + wind
    const dTimes = wx.daily?.time || [];
    if (dTimes.length) {
      lines.push('', '**7-Day Forecast:**');
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (let i = 0; i < Math.min(7, dTimes.length); i++) {
        const iso = dTimes[i] || '';
        const parts = iso.split('-').map((n) => Number(n));
        let dateLbl = iso;
        if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
          const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
          const wd = dayNames[dt.getUTCDay()] || '';
          const mo = monthNames[dt.getUTCMonth()] || '';
          const tag = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : wd;
          dateLbl = `${tag} (${wd} ${mo} ${parts[2]})`;
        }
        const hi = wx.daily?.temperature_2m_max?.[i];
        const lo = wx.daily?.temperature_2m_min?.[i];
        const pop = wx.daily?.precipitation_probability_max?.[i];
        const wMax = wx.daily?.wind_speed_10m_max?.[i];
        const dCond = WMO_WEATHER_LABELS[Number(wx.daily?.weather_code?.[i] ?? -1)] || 'Clear';
        const hiLo =
          typeof hi === 'number' && typeof lo === 'number'
            ? `High ${fmtTemp(hi)} / Low ${fmtTemp(lo)}`
            : '';
        const popStr = typeof pop === 'number' ? `${Math.round(pop)}% rain` : '';
        const windStr = typeof wMax === 'number' ? `Wind up to ${fmtWind(wMax)}` : '';
        const bits = [hiLo, dCond, popStr, windStr].filter(Boolean).join(' • ');
        lines.push(`- **${dateLbl}:** ${bits}`);
      }
    }

    // Compact next-12h hourly outlook (every 2 hours for readability + rain timing)
    const hTimes = wx.hourly?.time || [];
    if (hTimes.length && cur.time) {
      const curPrefix = cur.time.slice(0, 13); // YYYY-MM-DDTHH
      const startIdx = Math.max(0, hTimes.findIndex((t) => t >= curPrefix));
      const hourBullets: string[] = [];
      for (let idx = startIdx; idx < Math.min(hTimes.length, startIdx + 14); idx += 2) {
        const tStr = hTimes[idx] || '';
        const hh = Number(tStr.slice(11, 13));
        const hrLabel = Number.isFinite(hh)
          ? `${hh % 12 === 0 ? 12 : hh % 12}${hh >= 12 ? 'PM' : 'AM'}`
          : tStr.slice(11, 16);
        const tVal = wx.hourly?.temperature_2m?.[idx];
        const pVal = wx.hourly?.precipitation_probability?.[idx];
        if (typeof tVal === 'number') {
          hourBullets.push(
            `${hrLabel} ${fmtTemp(tVal)}${typeof pVal === 'number' ? ` (${Math.round(pVal)}% rain)` : ''}`
          );
        }
      }
      if (hourBullets.length) {
        lines.push('', `**Next 12h:** ${hourBullets.join(' · ')}`);
      }
    }

    return {
      answer: lines.join('\n'),
      sources: [{ title: 'Open-Meteo 7-Day Live Forecast', url: 'https://open-meteo.com/' }],
      modelUsed: 'Instant Weather API ($0 • <350ms)',
    };
  } catch {
    return null;
  }
}

export function extractWeatherLocation(query: string, fallbackLocation = ''): string | null {
  const q = query.trim();
  const isWeatherQuery = /\b(weather|temperature|temp|forecast|rain|raining|precipitation|snow|humid|humidity|degrees|windy|storm|sunny|cloudy)\b/i.test(
    q
  );
  if (!isWeatherQuery) return null;

  const stripTemporalTail = (raw: string): string =>
    raw
      .replace(
        /\b(?:right now|today|tonight|tomorrow|this\s+(?:week|weekend|morning|afternoon|evening)|next\s+(?:\d+\s+days?|week|weekend)|on\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?|(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day)?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:\s*,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|hourly|hour\s+by\s+hour|now|currently|please|will it rain|rain chance)\b/gi,
        ' '
      )
      .replace(/[?!.,]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  // Match "weather in Tallahassee, FL tomorrow" / "temperature for New York on Dec 28"
  const m1 = q.match(/\b(?:in|for|at|near)\s+([a-zA-Z0-9\s,.-]{2,64})/i);
  if (m1 && m1[1]) {
    const cleaned = stripTemporalTail(m1[1]);
    if (cleaned.length >= 2 && !/^(the|my|this|that|next|today|tomorrow|biking|kayaking|outdoor)$/i.test(cleaned)) {
      return cleaned;
    }
  }
  const m2 = q.match(/^([a-zA-Z\s,.-]{2,40}?)\s+(?:weather|temperature|forecast|rain)\b/i);
  if (m2 && m2[1]) {
    const cleaned = stripTemporalTail(m2[1]);
    if (
      cleaned.length >= 2 &&
      !/^(what|whats|what's|how|is|is it|will|will it|going to|chance of|any|current|today|tomorrow|local|the|my|check|get|show|tell me|can|does|do|should|it)\b/i.test(
        cleaned
      )
    ) {
      return cleaned;
    }
  }
  const fb = String(fallbackLocation || '').trim();
  return fb.length >= 2 ? fb : null;
}

/**
 * Live Web Search powered by Instant Weather fast-path (<350ms, $0) + Gemini 4 Hydrogen (minimal thinking, 15s cap)
 * with automatic DuckDuckGo fallback so searches never hang for a minute.
 */
export async function searchLiveWeb(options: {
  apiKey: string;
  query: string;
  units?: string;
  defaultLocation?: string;
}): Promise<WebSearchResult> {
  // Fast-path #1: Instant 7-Day + Hourly Weather (<350ms, $0)
  const weatherLoc = extractWeatherLocation(options.query, options.defaultLocation || '');
  if (weatherLoc) {
    const instant = await fetchInstantWeather(weatherLoc, options.units);
    if (instant) return instant;
  }

  // Fast-path #2: Slickdeals live deal feed for deal/discount/Slickdeals queries
  const wantsDeals = /\b(deal|deals|discount|discounts|sale|sales|clearance|promo|coupon|slickdeals)\b/i.test(
    options.query
  );
  const slickdealsPromise = wantsDeals
    ? searchSlickdealsFree(options.query).catch(() => ({ contextText: '', sources: [] }))
    : null;

  if (wantsDeals && /\bslickdeals\b/i.test(options.query) && slickdealsPromise) {
    const sd = await slickdealsPromise;
    if (sd.contextText) {
      return {
        answer: `**Live Slickdeals Results**\n${sd.contextText}`,
        sources: sd.sources.slice(0, 6),
        modelUsed: 'Slickdeals Live Feed ($0)',
      };
    }
  }

  // If no Gemini key is configured, go straight to $0 DuckDuckGo + Slickdeals!
  if (!options.apiKey?.trim()) {
    const [ddg, sd] = await Promise.all([
      searchDuckDuckGoFree(options.query),
      slickdealsPromise || Promise.resolve({ contextText: '', sources: [] }),
    ]);
    const combined = [sd.contextText ? `### Slickdeals Live Feed\n${sd.contextText}` : '', ddg.contextText]
      .filter(Boolean)
      .join('\n\n');
    const sources = [...sd.sources, ...ddg.sources].slice(0, 8);
    if (combined) {
      return {
        answer: combined,
        sources,
        modelUsed: 'DuckDuckGo + Slickdeals ($0)',
      };
    }
    throw new Error('No web results found. Add a Gemini API key for Google Search grounding.');
  }

  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { timeout: 15_000 },
  });

  const model = 'gemini-4-hydrogen';
  let timeoutHandle: NodeJS.Timeout | null = null;
  try {
    const res = await Promise.race([
      ai.models.generateContent({
        model,
        contents: `Search the live web and give a clear, accurate, concise answer (prefer crisp bullet points or a compact list) to: ${options.query}`,
        config: {
          thinkingConfig: { thinkingLevel: 'minimal' },
          tools: [{ googleSearch: {} }],
        },
      }),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error('Live search timed out after 15s')), 15_000);
      }),
    ]);
    if (timeoutHandle) clearTimeout(timeoutHandle);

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

    let answerText = (res.text || 'No web search results found.').trim();
    const mergedSources = [...sources];
    if (slickdealsPromise) {
      const sd = await slickdealsPromise;
      if (sd.contextText) {
        answerText = `${answerText}\n\n### Slickdeals Live Feed\n${sd.contextText}`;
        for (const s of sd.sources) {
          if (!seen.has(s.url)) {
            seen.add(s.url);
            mergedSources.push(s);
          }
        }
      }
    }

    return {
      answer: answerText,
      sources: mergedSources.slice(0, 8),
      modelUsed: model,
    };
  } catch {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    // Fast DuckDuckGo $0 fallback if Gemini Search grounding stalls
    const ddg = await searchDuckDuckGoFree(options.query);
    if (ddg.contextText) {
      return {
        answer: ddg.contextText,
        sources: ddg.sources,
        modelUsed: 'DuckDuckGo Instant Fallback ($0)',
      };
    }
    throw new Error('Live web search timed out. Please try again.');
  }
}

export async function askExternalOpenAiCompatible(options: {
  baseUrl: string;
  apiKey: string;
  model: string;
  question: string;
  imageBase64?: string;
  clipboardText?: string;
  signal?: AbortSignal;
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
    signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000),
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
 * Escalates analytical, stats/graph, research, coding, or deep-dive questions smartly:
 * - 'auto' uses our local intent classifier so everyday stats, graphs, research, and coding
 *   run on fast, affordable Gemini 4 Hydrogen instead of burning expensive Carbon!
 * - Carbon only runs when explicitly requested ("think deeper", "use carbon", Retry Smarter) or
 *   when the prompt genuinely requires deep multi-step reasoning/proof/architecture.
 * - Supports AbortSignal for instant "⚡ Answer Now" downgrade to the next faster model!
 */
export async function askDeepThinker(options: {
  apiKey: string;
  question: string;
  model?: 'auto' | 'gemini-4-hydrogen' | 'gemini-4-carbon' | 'gemini-4-neon' | 'external';
  intelligencePreset?: 'auto' | 'fast' | 'max';
  forceFaster?: boolean;
  signal?: AbortSignal;
  imageBase64?: string;
  clipboardText?: string;
  externalConfig?: {
    provider: string;
    baseUrl: string;
    apiKey: string;
    balancedModel?: string;
    model: string;
  };
}): Promise<DeepThinkResult> {
  const hasExternal = Boolean(
    options.externalConfig &&
      options.externalConfig.provider !== 'none' &&
      options.externalConfig.apiKey
  );
  const cls = intentClassifier.classify(options.question, {
    hasImage: Boolean(options.imageBase64),
    intelligencePreset: options.intelligencePreset,
  });

  if ((options.model === 'external' || (options.model === 'auto' && !options.apiKey?.trim())) && hasExternal) {
    const extModel =
      options.forceFaster || cls.intent !== 'deep'
        ? options.externalConfig!.balancedModel?.trim() || options.externalConfig!.model
        : options.externalConfig!.model;
    return askExternalOpenAiCompatible({
      baseUrl: options.externalConfig!.baseUrl,
      apiKey: options.externalConfig!.apiKey,
      model: extModel,
      question: options.question,
      imageBase64: options.imageBase64,
      clipboardText: options.clipboardText,
      signal: options.signal,
    });
  }

  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { timeout: options.forceFaster ? 30_000 : 90_000 },
  });

  // Smart default: route everyday research/stats/charts/coding to Hydrogen (3-4x faster & cheaper than Carbon!)
  const candidates: string[] = options.forceFaster
    ? ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']
    : options.model === 'gemini-4-carbon'
      ? ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon']
      : options.model === 'gemini-4-neon'
        ? ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon']
        : options.model === 'gemini-4-hydrogen'
          ? ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-4-neon']
          : cls.intent === 'deep' || options.intelligencePreset === 'max'
            ? ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon']
            : ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-4-neon'];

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
  for (const model of candidates) {
    if (options.signal?.aborted) {
      throw new Error('ABORTED_FOR_FAST_ANSWER');
    }
    try {
      const cfg: Record<string, unknown> = {
        systemInstruction:
          'You are Mr. Handy’s analytical specialist engine. Return a clear, accurate, well-structured answer (with a crisp executive takeaway at the top so the voice assistant can summarize it cleanly out loud).',
      };
      if (model.includes('flash')) {
        cfg.thinkingConfig = { thinkingLevel: 'minimal' };
      } else if (model === 'gemini-4-hydrogen') {
        cfg.thinkingConfig = { thinkingLevel: 'low' };
      }
      const reqPromise = ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: cfg,
      });
      const res = options.signal
        ? await Promise.race([
            reqPromise,
            new Promise<never>((_, reject) => {
              if (options.signal!.aborted) reject(new Error('ABORTED_FOR_FAST_ANSWER'));
              options.signal!.addEventListener('abort', () => reject(new Error('ABORTED_FOR_FAST_ANSWER')), {
                once: true,
              });
            }),
          ])
        : await reqPromise;
      return {
        answer: (res.text || 'No response from specialist model.').trim(),
        modelUsed: model,
      };
    } catch (err) {
      const msg = String((err as Error)?.message || err);
      if (msg.includes('ABORTED_FOR_FAST_ANSWER') || options.signal?.aborted) {
        throw new Error('ABORTED_FOR_FAST_ANSWER');
      }
      lastErr = `${model}: ${msg}`;
    }
  }

  // Automatic failover to External OpenRouter/OpenAI model if Gemini fails!
  if (hasExternal && !options.signal?.aborted) {
    return askExternalOpenAiCompatible({
      baseUrl: options.externalConfig!.baseUrl,
      apiKey: options.externalConfig!.apiKey,
      model: options.externalConfig!.balancedModel?.trim() || options.externalConfig!.model,
      question: options.question,
      imageBase64: options.imageBase64,
      clipboardText: options.clipboardText,
      signal: options.signal,
    });
  }

  throw new Error(`Specialist escalation failed. ${lastErr}`);
}

export interface TieredGeminiResult {
  answer: string;
  modelUsed: string;
  tier: 'Flash' | 'Hydrogen' | 'Neon' | 'Carbon';
  latencyMs: number;
}

/**
 * Smart cost- and latency-aware Gemini chat router:
 * - Casual chat / quick Q&A -> gemini-2.5-flash (sub-second, pennies)
 * - Complex reasoning / coding / math -> gemini-4-hydrogen (fallback: gemini-2.5-flash)
 * - MCP / multi-step tool control -> gemini-4-neon (fallback: gemini-4-hydrogen -> gemini-2.5-flash)
 * - Explicit deep-thinker request -> gemini-4-carbon (only when requested!)
 */
export async function askGeminiTieredChat(options: {
  apiKey: string;
  systemPrompt: string;
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  imageBase64?: string;
  requiresTools?: boolean;
  intelligencePreset?: 'auto' | 'fast' | 'max';
  forceTier?: TieredGeminiResult['tier'];
  signal?: AbortSignal;
}): Promise<TieredGeminiResult> {
  const t0 = Date.now();
  const cleanPrompt = String(options.prompt || '').trim();
  const low = cleanPrompt.toLowerCase();

  const cls = intentClassifier.classify(cleanPrompt, {
    hasImage: Boolean(options.imageBase64),
    intelligencePreset: options.intelligencePreset,
  });

  const isCasualChitChat =
    !options.imageBase64 &&
    cleanPrompt.length <= 80 &&
    /^(hi|hey|hello|good (morning|afternoon|evening|night)|how are you|what'?s up|sup|thanks|thank you|cool|nice|ok|okay|lol|haha|bye|goodbye|who are you|tell me a joke)\b/i.test(
      low
    );

  const wantsLiveWeb =
    cls.intent === 'search' ||
    /\b(rating|ratings|score|scores|news|latest|today|yesterday|price|prices|cost|release|weather|forecast|season|episode|imdb|rotten tomatoes|stock|crypto|election|who won|when does|current|2025|2026|2027)\b/i.test(
      low
    );

  const tier: TieredGeminiResult['tier'] = options.forceTier
    ? options.forceTier
    : cls.intent === 'deep'
      ? 'Carbon'
      : options.requiresTools || cls.intent === 'desktop'
        ? 'Neon'
        : cls.intent === 'balanced' || cls.intent === 'vision'
          ? 'Hydrogen'
          : 'Flash';

  const candidates: string[] =
    tier === 'Carbon'
      ? ['gemini-4-carbon', 'gemini-4-neon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
      : tier === 'Neon'
        ? ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
        : tier === 'Hydrogen'
          ? ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
          : isCasualChitChat && !wantsLiveWeb
            ? ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
            : ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];

  const genaiMod = await loadGenAI();
  const ai = new genaiMod.GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { timeout: tier === 'Carbon' ? 75_000 : 30_000 },
  });

  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];
  for (const h of (options.history || []).slice(-8)) {
    const txt = String(h.text || '').trim();
    if (!txt) continue;
    contents.push({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: txt }],
    });
  }
  const userParts: Array<Record<string, unknown>> = [{ text: cleanPrompt }];
  if (options.imageBase64) {
    userParts.push({ inlineData: { mimeType: 'image/jpeg', data: options.imageBase64 } });
  }
  contents.push({ role: 'user', parts: userParts });

  let lastErr = '';
  for (const model of candidates) {
    try {
      const cfg: Record<string, unknown> = {
        systemInstruction:
          `${options.systemPrompt}\nNever reply with placeholder promises like "Let me fetch that" without providing the actual answer.`,
      };
      if (model.includes('flash')) {
        cfg.thinkingConfig = { thinkingLevel: 'minimal' };
      } else if (tier !== 'Carbon') {
        cfg.thinkingConfig = { thinkingLevel: 'low' };
      }
      if (wantsLiveWeb) {
        cfg.tools = [{ googleSearch: {} }];
      }
      const res = await ai.models.generateContent({
        model,
        contents,
        config: cfg,
      });
      const answer = (res.text || '').trim();
      if (answer) {
        return {
          answer,
          modelUsed: model,
          tier: model.includes('flash') ? 'Flash' : tier,
          latencyMs: Date.now() - t0,
        };
      }
    } catch (err) {
      lastErr = `${model}: ${String((err as Error)?.message || err)}`;
    }
  }

  throw new Error(`Gemini chat failed: ${lastErr || 'empty response'}`);
}
