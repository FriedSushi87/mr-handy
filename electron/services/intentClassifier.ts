import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFileAsync } from './atomicStore';
import { MCP_APP_PRESETS, McpAppPreset } from './mcpHub';

export type ClassifiedIntent = 'fast' | 'balanced' | 'deep' | 'desktop' | 'vision' | 'search' | 'image';

export interface ClassificationResult {
  intent: ClassifiedIntent;
  confidence: number; // 0..1
  scores: Record<ClassifiedIntent, number>;
  matchedAppPreset?: McpAppPreset;
  reason: string;
}

interface LearnedWeightStore {
  version: 1;
  tokenBoosts: Record<string, Partial<Record<ClassifiedIntent, number>>>;
  correctionCount: number;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'what', 'when', 'where',
  'your', 'you', 'can', 'could', 'would', 'please', 'just', 'into', 'about', 'some',
  'more', 'very', 'like', 'make', 'want', 'need', 'how', 'why', 'are', 'was', 'were',
  'will', 'should', 'there', 'their', 'them', 'then', 'than', 'hey', 'handy', 'mr',
]);

// Lightweight curated prototype vocabulary (~0 MB, <1ms CPU) covering all 7 Mr. Handy roles.
const PROTOTYPE_WEIGHTS: Record<ClassifiedIntent, Array<[string, number]>> = {
  fast: [
    ['hello', 3.0], ['hi', 3.0], ['hey', 2.2], ['thanks', 3.0], ['thank', 2.4],
    ['joke', 3.0], ['riddle', 2.4], ['define', 2.2], ['meaning', 2.0], ['translate', 2.4],
    ['summarize briefly', 2.5], ['tldr', 2.8], ['quick', 1.8], ['yes', 1.8], ['no', 1.8],
    ['who are', 2.6], ['how are', 2.6], ['good morning', 3.0], ['good night', 3.0],
  ],
  balanced: [
    ['stats', 3.2], ['statistics', 3.2], ['chart', 3.4], ['graph', 3.4], ['plot', 3.0],
    ['table', 2.6], ['compare', 3.0], ['comparison', 3.0], ['versus', 2.6], ['pros', 2.5],
    ['cons', 2.5], ['research', 2.8], ['summarize', 2.4], ['explain', 2.2], ['breakdown', 2.8],
    ['widget', 3.0], ['html', 2.6], ['code', 2.6], ['script', 2.8], ['function', 2.5],
    ['debug', 2.8], ['fix', 2.0], ['typescript', 3.0], ['python', 3.0], ['kotlin', 3.0],
    ['javascript', 3.0], ['sql', 3.0], ['regex', 3.0], ['plan', 2.2], ['outline', 2.5],
    ['draft', 2.5], ['email', 2.0], ['write', 2.0], ['report', 2.6], ['dashboard', 3.0],
    ['hydrogen', 5.0], ['balanced', 4.0], ['medium', 2.4],
  ],
  deep: [
    ['think deeper', 7.0], ['deep think', 7.0], ['use carbon', 8.0], ['gemini carbon', 8.0],
    ['deep research', 5.5], ['architecture', 4.0], ['comprehensive', 3.8], ['audit', 3.6],
    ['prove', 4.2], ['theorem', 4.5], ['mathematical', 3.8], ['calculus', 3.8],
    ['differential', 3.8], ['security review', 4.5], ['tradeoffs', 3.4], ['refactor entire', 4.5],
    ['multi-file', 4.0], ['formal', 3.2], ['complex', 2.6], ['rigorous', 3.8],
    ['step by step proof', 5.0], ['root cause analysis', 4.2], ['use opus', 6.0], ['use o3', 6.0],
  ],
  desktop: [
    ['click', 3.8], ['press', 3.0], ['hotkey', 3.8], ['scroll', 3.2], ['type into', 4.2],
    ['fill out', 4.0], ['automate', 4.2], ['control my pc', 5.0], ['control pc', 4.8],
    ['use neon', 7.0], ['gemini neon', 7.0], ['mcp', 4.5], ['button', 2.8], ['menu', 2.4],
    ['window', 2.6], ['settings', 2.4], ['photocraft', 4.2], ['vectorcraft', 4.2],
    ['artcraft', 4.2], ['blender', 4.2], ['figma', 4.0], ['canva', 4.0], ['gimp', 4.2],
    ['photoshop', 4.0], ['ffmpeg', 4.0], ['home assistant', 4.5], ['lights', 3.0],
    ['thermostat', 3.2], ['layer', 2.8], ['filter', 2.4], ['render', 2.6],
  ],
  vision: [
    ['look at my screen', 6.5], ['on my screen', 5.5], ['see my screen', 6.0],
    ['screenshot', 5.0], ['what is this', 3.4], ['what am i looking at', 6.0],
    ['read this', 3.2], ['blinking', 3.0], ['popup', 2.8], ['corner', 2.4],
    ['highlight', 4.5], ['where is the', 3.6], ['point to', 3.8], ['inspect screen', 5.5],
    ['ocr', 4.5], ['this picture', 4.2], ['this image', 4.0],
  ],
  search: [
    ['latest', 3.4], ['news', 3.4], ['today', 2.8], ['yesterday', 2.8], ['current', 2.8],
    ['price', 3.2], ['prices', 3.2], ['cost', 2.6], ['deal', 3.8], ['deals', 3.8],
    ['slickdeals', 5.5], ['score', 3.0], ['scores', 3.0], ['rating', 3.4], ['ratings', 3.4],
    ['release date', 4.2], ['weather', 3.5], ['forecast', 3.5], ['imdb', 4.0],
    ['rotten tomatoes', 4.5], ['stock', 3.2], ['crypto', 3.2], ['who won', 4.2],
    ['search the web', 5.0], ['look up', 3.6], ['2026', 2.8], ['2027', 2.8],
  ],
  image: [
    ['generate an image', 7.0], ['generate image', 7.0], ['create an image', 6.5],
    ['draw a', 5.5], ['draw me', 5.5], ['paint a', 5.5], ['make a picture', 6.0],
    ['generate art', 6.0], ['nano banana', 7.5], ['wallpaper', 4.2], ['illustration of', 5.0],
    ['logo design', 4.2], ['render an image', 5.5], ['photorealistic', 5.0],
  ],
};

function tokenize(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

class LocalIntentClassifier {
  private storePath = '';
  private learned: LearnedWeightStore = { version: 1, tokenBoosts: {}, correctionCount: 0 };
  private loaded = false;

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const dir = app?.getPath?.('userData');
      if (!dir) return;
      this.storePath = path.join(dir, 'intent-router-feedback.json');
      if (fs.existsSync(this.storePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as Partial<LearnedWeightStore>;
        if (parsed && parsed.tokenBoosts && typeof parsed.tokenBoosts === 'object') {
          this.learned = {
            version: 1,
            tokenBoosts: parsed.tokenBoosts,
            correctionCount: Number(parsed.correctionCount || 0),
          };
        }
      }
    } catch {
      // ignore
    }
  }

  /**
   * Self-tuning hook: whenever the user clicks "Retry Smarter" (-> deep/balanced) or
   * "Answer Now" (-> balanced/fast), reinforce the prompt's distinctive tokens locally.
   */
  recordCorrection(prompt: string, preferredIntent: ClassifiedIntent): void {
    this.ensureLoaded();
    const tokens = Array.from(new Set(tokenize(prompt))).slice(0, 14);
    if (!tokens.length) return;
    for (const tok of tokens) {
      if (tok.length < 3) continue;
      if (!this.learned.tokenBoosts[tok]) this.learned.tokenBoosts[tok] = {};
      const cur = Number(this.learned.tokenBoosts[tok]![preferredIntent] || 0);
      this.learned.tokenBoosts[tok]![preferredIntent] = Math.min(4.5, +(cur + 0.65).toFixed(2));
    }
    this.learned.correctionCount += 1;
    // Cap vocabulary to keep file tiny (<15 KB)
    const keys = Object.keys(this.learned.tokenBoosts);
    if (keys.length > 400) {
      for (const k of keys.slice(0, keys.length - 400)) {
        delete this.learned.tokenBoosts[k];
      }
    }
    if (this.storePath) {
      void atomicWriteFileAsync(this.storePath, JSON.stringify(this.learned, null, 2));
    }
  }

  getStats(): { correctionCount: number; learnedTokens: number } {
    this.ensureLoaded();
    return {
      correctionCount: this.learned.correctionCount,
      learnedTokens: Object.keys(this.learned.tokenBoosts).length,
    };
  }

  classify(
    prompt: string,
    opts?: { includeScreen?: boolean; hasImage?: boolean; intelligencePreset?: 'auto' | 'fast' | 'max' }
  ): ClassificationResult {
    this.ensureLoaded();
    const clean = String(prompt || '').trim();
    const lower = clean.toLowerCase();
    const tokens = tokenize(clean);

    const scores: Record<ClassifiedIntent, number> = {
      fast: 0.4,
      balanced: 0,
      deep: 0,
      desktop: 0,
      vision: 0,
      search: 0,
      image: 0,
    };

    // 1. Phrase + unigram prototype scoring
    for (const intent of Object.keys(PROTOTYPE_WEIGHTS) as ClassifiedIntent[]) {
      for (const [phrase, weight] of PROTOTYPE_WEIGHTS[intent]) {
        if (phrase.includes(' ')) {
          if (lower.includes(phrase)) scores[intent] += weight;
        } else if (tokens.includes(phrase)) {
          scores[intent] += weight;
        }
      }
    }

    // 2. Apply user self-tuned corrections from past "Retry Smarter" / "Answer Now" clicks
    for (const tok of tokens) {
      const boost = this.learned.tokenBoosts[tok];
      if (!boost) continue;
      for (const [intent, delta] of Object.entries(boost) as Array<[ClassifiedIntent, number]>) {
        if (typeof delta === 'number' && Number.isFinite(delta)) {
          scores[intent] += delta;
        }
      }
    }

    // 3. Structural signals
    if (opts?.includeScreen || opts?.hasImage) {
      scores.vision += 5.5;
    }
    if (clean.length > 260) {
      scores.balanced += 2.6;
    }
    if (clean.length > 650) {
      scores.deep += 2.2;
    }
    if (clean.length <= 55 && scores.balanced < 2 && scores.desktop < 2 && scores.search < 2 && scores.vision < 2 && scores.image < 2 && scores.deep < 2) {
      scores.fast += 2.2;
    }

    // 4. Match MCP app presets (useful for proactive setup offer + tool routing)
    const matchedAppPreset = this.matchAppPreset(lower);

    // 5. Pick winning intent respecting Intelligence Preset ('fast' biases down, 'max' biases up)
    let bestIntent: ClassifiedIntent = 'fast';
    let bestScore = -1;
    let secondScore = 0;
    for (const intent of Object.keys(scores) as ClassifiedIntent[]) {
      if (scores[intent] > bestScore) {
        secondScore = bestScore;
        bestScore = scores[intent];
        bestIntent = intent;
      } else if (scores[intent] > secondScore) {
        secondScore = scores[intent];
      }
    }

    const preset = opts?.intelligencePreset || 'auto';
    if (preset === 'fast' && bestIntent === 'deep' && !/\b(use carbon|think deeper|deep think)\b/i.test(lower)) {
      bestIntent = 'balanced';
    } else if (preset === 'fast' && bestIntent === 'balanced' && scores.balanced < 4.5) {
      bestIntent = 'fast';
    } else if (preset === 'max' && bestIntent === 'fast' && clean.length > 36) {
      bestIntent = 'balanced';
    }

    const totalPos = Math.max(1, bestScore + Math.max(0, secondScore));
    const confidence = Math.max(0.35, Math.min(0.99, +(bestScore / totalPos).toFixed(2)));

    return {
      intent: bestIntent,
      confidence,
      scores,
      matchedAppPreset,
      reason: `Local classifier -> ${bestIntent} (conf=${Math.round(confidence * 100)}%, score=${bestScore.toFixed(1)})`,
    };
  }

  matchAppPreset(lowerPrompt: string): McpAppPreset | undefined {
    // Explicit app name matches first (never trigger on generic words like "file" or "song")
    const explicitAppMap: Array<[RegExp, string]> = [
      [/\bphotocraft\b/i, 'artcraft-photocraft'],
      [/\bvectorcraft\b/i, 'artcraft-vectorcraft'],
      [/\bartcraft\s+studio\b|\bartcraft\b/i, 'artcraft-studio'],
      [/\bblender\b/i, 'blender'],
      [/\bfigma\b/i, 'figma'],
      [/\bcanva\b/i, 'canva'],
      [/\bgimp\b|\binkscape\b|\bkrita\b/i, 'gimp'],
      [/\bphotoshop\b/i, 'photoshop'],
      [/\bffmpeg\b/i, 'ffmpeg'],
      [/\bhome\s+assistant\b/i, 'home-assistant'],
      [/\bobsidian\b/i, 'filesystem'],
      [/\bgithub\b/i, 'github'],
      [/\bspotify\b/i, 'spotify'],
    ];
    for (const [re, id] of explicitAppMap) {
      if (re.test(lowerPrompt)) {
        return MCP_APP_PRESETS.find((p) => p.id === id);
      }
    }
    return undefined;
  }

  /**
   * Detects when the user asks Mr. Handy to control/interact with an MCP-capable app
   * that is NOT yet connected to the MCP Hub, so Mr. Handy can proactively offer to set it up!
   */
  detectUnconnectedMcpApp(
    prompt: string,
    connectedPresetIds: Set<string>,
    connectedServerNames: string[] = []
  ): McpAppPreset | null {
    const low = String(prompt || '').toLowerCase();
    // Only suggest when the user is asking to control/interact/edit/play/check inside that app
    if (!/\b(open|edit|blur|crop|export|create|build|add|change|set|play|queue|playlist|turn|toggle|check|list|render|resize|design|draw|layer|filter|scene|frame|issue|pr|repo|note|vault|trim|convert|gif|control|use|in|on)\b/i.test(low)) {
      return null;
    }
    const preset = this.matchAppPreset(low);
    if (!preset) return null;
    if (connectedPresetIds.has(preset.id)) return null;
    const presetKey = preset.name.toLowerCase().split(' ')[0];
    if (connectedServerNames.some((n) => n.toLowerCase().includes(presetKey))) return null;
    return preset;
  }

  /**
   * Automatic Scope & Difficulty Escalation Assessor:
   * Determines whether a request warrants a full multi-agent Antigravity mission
   * WITHOUT requiring the user to explicitly say "Antigravity".
   */
  assessMissionScope(prompt: string): {
    shouldEscalateToAntigravity: boolean;
    reason: string;
    suggestedWorkers: string[];
  } {
    const clean = String(prompt || '').trim();
    const low = clean.toLowerCase();
    if (!clean || clean.length < 18) {
      return { shouldEscalateToAntigravity: false, reason: 'Short/simple turn', suggestedWorkers: [] };
    }

    // Explicit opt-in
    if (/\b(antigravity|agy|engineering crew|swarm|multi-agent|background mission)\b/i.test(low)) {
      return {
        shouldEscalateToAntigravity: true,
        reason: 'Explicit multi-agent mission requested',
        suggestedWorkers: ['planner', 'builder', 'verifier'],
      };
    }

    let score = 0;
    const workers = new Set<string>();

    // 1. Multi-file / repository / software build cues
    if (
      /\b(build me a|create a (?:web |full |new )?(?:app|website|dashboard|tool|plugin|extension|service)|add a feature|implement|refactor|multi-file|across the repo|codebase|pull request|open a pr|fix the bug in my|run the tests and fix)\b/i.test(
        low
      )
    ) {
      score += 3;
      workers.add('architect');
      workers.add('coder');
      workers.add('tester');
    }

    // 2. Parallel multi-source research / deliverable synthesis cues
    if (
      /\b(deep dive|comprehensive report|research (?:these|multiple|all|top \d+)|compare \d+|audit my|investigate .* and build|full breakdown .* and create)\b/i.test(
        low
      )
    ) {
      score += 2.5;
      workers.add('researcher');
      workers.add('synthesizer');
    }

    // 3. Compound multi-stage execution cues ("... and then test/build/deploy ...")
    if (
      /\b(and then|after that|also build|and run tests|and verify|in the background while|ping me when)\b/i.test(
        low
      ) &&
      clean.length > 55
    ) {
      score += 1.5;
      workers.add('verifier');
    }

    // Guardrail: never escalate simple single-app butler actions (weather, spotify, alarms, volume)
    if (
      /\b(weather|forecast|spotify|play |pause|volume|mute|alarm|timer|flashlight|brightness|what time)\b/i.test(
        low
      ) &&
      score < 3
    ) {
      return { shouldEscalateToAntigravity: false, reason: 'Everyday butler command', suggestedWorkers: [] };
    }

    const shouldEscalate = score >= 3;
    return {
      shouldEscalateToAntigravity: shouldEscalate,
      reason: shouldEscalate
        ? `High-scope engineering/research mission detected (score=${score.toFixed(1)})`
        : `Standard single-worker scope (score=${score.toFixed(1)})`,
      suggestedWorkers: Array.from(workers),
    };
  }
}

export const intentClassifier = new LocalIntentClassifier();
