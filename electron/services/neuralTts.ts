import { app } from 'electron';
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const DEFAULT_NEURAL_VOICE = 'en-GB-RyanNeural';

export const NEURAL_VOICE_PRESETS = [
  { id: 'en-GB-RyanNeural', label: 'British Gentleman — Ryan (Neural $0, Recommended)' },
  { id: 'en-GB-ThomasNeural', label: 'British Classic Butler — Thomas (Neural $0)' },
  { id: 'en-GB-SoniaNeural', label: 'British Refined — Sonia (Neural $0)' },
  { id: 'en-US-GuyNeural', label: 'American Warm — Guy (Neural $0)' },
  { id: 'en-US-AriaNeural', label: 'American Crisp — Aria (Neural $0)' },
  { id: 'en-AU-WilliamNeural', label: 'Australian — William (Neural $0)' },
];

export const PIPER_VOICE_ID = 'en_GB-alan-medium';
const PIPER_MODEL_URL =
  'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alan/medium/en_GB-alan-medium.onnx';
const PIPER_CONFIG_URL =
  'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_GB/alan/medium/en_GB-alan-medium.onnx.json';

interface TtsJob {
  id: number;
  payload: string;
  resolve: (res: { ok: boolean; audioBase64?: string; mimeType?: string; engine?: string; error?: string }) => void;
  timer: NodeJS.Timeout;
}

function killTree(proc: ChildProcessWithoutNullStreams | null): void {
  if (!proc) return;
  const pid = proc.pid;
  try {
    proc.kill();
  } catch {
    // ignore
  }
  if (process.platform === 'win32' && pid) {
    try {
      spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      }).unref();
    } catch {
      // ignore
    }
  }
}

/**
 * Cross-platform Mr. Handy Speech Parity Filter (matched identically on Android):
 * - Strips code blocks, raw URIs (spotify:..., http://..., file://...), and Markdown symbols
 * - Detects long bullet/numbered/table breakdowns (>= 3 list rows): keeps full formatted detail on screen
 *   while speaking ONLY the crisp conversational intro/outro takeaway + "Full details are on your screen, sir."
 */
export function prepareForSpeech(text: string, maxChars = 420): string {
  const raw = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\((?:spotify|https?|file|mailto):[^)\s]+\)/gi, '')
    .replace(/\b(?:spotify|https?|file|mailto):\S+/gi, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!raw) return '';

  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const isListOrTableLine = (l: string) =>
    /^([-*•]|\d+[.)])\s+/.test(l) || /^\|.+\|$/.test(l);

  const listCount = lines.filter(isListOrTableLine).length;
  let candidate: string;
  if (listCount >= 3) {
    // Keep concise prose lines outside the list/table (intro + closing takeaway), drop monotonous item-by-item reading!
    const proseLines = lines
      .filter((l) => !isListOrTableLine(l) && !/^#{1,6}\s+/.test(l) && !/^---+$/.test(l))
      .map((l) => l.replace(/[*_`#>|]/g, '').replace(/:$/, '.').trim())
      .filter((l) => l.length > 2);
    const intro = proseLines[0] || '';
    const outro = proseLines.length > 1 ? proseLines[proseLines.length - 1] : '';
    const combined = [intro, outro]
      .filter(Boolean)
      .filter((v, idx, arr) => arr.indexOf(v) === idx)
      .join(' ');
    const base = combined || 'I have gathered the full breakdown for you, sir.';
    candidate = /\bon your screen\b/i.test(base)
      ? base
      : `${base.replace(/[.!?]*$/, '.')} Full details are on your screen, sir.`;
  } else {
    candidate = raw
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^---+$/gm, ' ')
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  candidate = candidate.replace(/\s+/g, ' ').trim();
  if (candidate.length <= maxChars) return candidate;
  const cut = candidate.slice(0, maxChars);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastStop > maxChars * 0.45) return cut.slice(0, lastStop + 1).trim();
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.55 ? cut.slice(0, lastSpace) : cut).trim()}.`;
}

export function sanitizeSpeechText(text: string, maxChars = 420): string {
  return prepareForSpeech(text, maxChars);
}

function getPiperDir(): string {
  return path.join(app.getPath('userData'), 'voices', 'piper');
}

export function getPiperVoiceStatus(): {
  installed: boolean;
  voiceId: string;
  modelPath: string;
  sizeMb: number;
} {
  const dir = getPiperDir();
  const modelPath = path.join(dir, `${PIPER_VOICE_ID}.onnx`);
  const cfgPath = `${modelPath}.json`;
  const installed = fs.existsSync(modelPath) && fs.existsSync(cfgPath);
  let sizeMb = 0;
  if (installed) {
    try {
      sizeMb = Number((fs.statSync(modelPath).size / (1024 * 1024)).toFixed(1));
    } catch {
      // ignore
    }
  }
  return { installed, voiceId: PIPER_VOICE_ID, modelPath, sizeMb };
}

/**
 * 1-click download of ~63MB 100% air-gapped British male neural voice (`en_GB-alan-medium` ONNX) for Piper TTS.
 */
export async function downloadPiperBritishVoice(
  onProgress?: (ev: { percent: number; downloadedMb: number; totalMb?: number; stage: string }) => void
): Promise<{ ok: boolean; modelPath?: string; error?: string }> {
  const dir = getPiperDir();
  fs.mkdirSync(dir, { recursive: true });
  const modelPath = path.join(dir, `${PIPER_VOICE_ID}.onnx`);
  const cfgPath = `${modelPath}.json`;
  const partPath = `${modelPath}.part`;

  try {
    onProgress?.({ percent: 2, downloadedMb: 0, stage: 'Downloading voice config…' });
    const cfgRes = await fetch(PIPER_CONFIG_URL, { signal: AbortSignal.timeout(20_000) });
    if (!cfgRes.ok) throw new Error(`Voice config download HTTP ${cfgRes.status}`);
    await fs.promises.writeFile(cfgPath, await cfgRes.text(), 'utf8');

    const res = await fetch(PIPER_MODEL_URL, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok || !res.body) throw new Error(`Voice model download HTTP ${res.status}`);
    const totalBytes = Number(res.headers.get('content-length') || 0);
    const totalMb = totalBytes > 0 ? Number((totalBytes / (1024 * 1024)).toFixed(1)) : undefined;
    let downloaded = 0;
    let lastEmit = 0;

    const out = fs.createWriteStream(partPath);
    const stream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
    stream.on('data', (chunk: Buffer) => {
      downloaded += chunk.length;
      const now = Date.now();
      if (now - lastEmit >= 160 || (totalBytes > 0 && downloaded >= totalBytes)) {
        lastEmit = now;
        const pct = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 50;
        onProgress?.({
          percent: pct,
          downloadedMb: Number((downloaded / (1024 * 1024)).toFixed(1)),
          totalMb,
          stage: 'Downloading British neural voice (en_GB-alan-medium)…',
        });
      }
    });
    await pipeline(stream, out);

    const st = fs.statSync(partPath);
    if (st.size < 5 * 1024 * 1024) {
      throw new Error('Downloaded Piper voice file was unexpectedly small.');
    }
    if (fs.existsSync(modelPath)) fs.unlinkSync(modelPath);
    fs.renameSync(partPath, modelPath);
    onProgress?.({
      percent: 100,
      downloadedMb: Number((st.size / (1024 * 1024)).toFixed(1)),
      totalMb: Number((st.size / (1024 * 1024)).toFixed(1)),
      stage: 'British offline neural voice ready!',
    });
    piperWorker.resetCooldown();
    piperWorker.ensureStarted();
    return { ok: true, modelPath };
  } catch (err) {
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {
      // ignore
    }
    return { ok: false, error: String((err as Error)?.message || err) };
  }
}

/**
 * Pre-warmed $0 Microsoft Edge Neural TTS worker via `uv` + `edge-tts`.
 * - Single persistent asyncio event loop + 8s per-request asyncio.wait_for timeout
 * - Request-ID correlation (zero FIFO desync on timeout)
 * - Drains stderr, kills process tree on stop, and retries after cooldown
 */
class EdgeNeuralTtsWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private retryAfterMs = 0;
  private nextId = 1;
  private queue: TtsJob[] = [];
  private activeJob: TtsJob | null = null;

  ensureStarted(): void {
    if (this.proc && !this.proc.killed) return;
    if (Date.now() < this.retryAfterMs) return;
    this.ready = false;

    const pyCode = [
      'import sys, json, base64, asyncio',
      'try:',
      '    import edge_tts',
      '    print("TTS_READY", flush=True)',
      'except Exception as e:',
      '    print("TTS_FATAL:" + str(e), flush=True)',
      '    sys.exit(1)',
      'async def synth(text, voice, rate):',
      '    comm = edge_tts.Communicate(text, voice=voice, rate=rate)',
      '    chunks = []',
      '    async for chunk in comm.stream():',
      '        if chunk.get("type") == "audio":',
      '            chunks.append(chunk["data"])',
      '    return b"".join(chunks)',
      'async def main():',
      '    loop = asyncio.get_running_loop()',
      '    while True:',
      '        line = await loop.run_in_executor(None, sys.stdin.readline)',
      '        if not line:',
      '            break',
      '        raw = line.strip()',
      '        if not raw:',
      '            continue',
      '        req_id = 0',
      '        try:',
      '            req = json.loads(raw)',
      '            req_id = int(req.get("id", 0))',
      '            data = await asyncio.wait_for(synth(req.get("text", ""), req.get("voice", "en-GB-RyanNeural"), req.get("rate", "+4%")), timeout=8.0)',
      '            if not data:',
      '                print(json.dumps({"id": req_id, "ok": False, "error": "empty audio"}), flush=True)',
      '            else:',
      '                print(json.dumps({"id": req_id, "ok": True, "audio": base64.b64encode(data).decode("ascii")}), flush=True)',
      '        except Exception as e:',
      '            print(json.dumps({"id": req_id, "ok": False, "error": str(e)}), flush=True)',
      'asyncio.run(main())',
    ].join('\n');

    let spawned: ChildProcessWithoutNullStreams;
    try {
      spawned = spawn(
        'uv',
        ['run', '--python', '3.12', '--with', 'edge-tts', 'python', '-u', '-c', pyCode],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    } catch {
      this.retryAfterMs = Date.now() + 30_000;
      return;
    }

    this.proc = spawned;
    spawned.stderr.resume();

    spawned.on('error', () => {
      if (this.proc !== spawned) return;
      this.retryAfterMs = Date.now() + 30_000;
      this.ready = false;
      this.proc = null;
      this.flushAllWithError('Edge Neural TTS spawn error');
    });

    const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.proc !== spawned) return;
      const trimmed = line.trim();
      if (trimmed === 'TTS_READY') {
        this.ready = true;
        this.retryAfterMs = 0;
        this.pump();
        return;
      }
      if (trimmed.startsWith('TTS_FATAL:')) {
        this.retryAfterMs = Date.now() + 60_000;
        this.ready = false;
        this.flushAllWithError(trimmed.slice('TTS_FATAL:'.length));
        return;
      }
      if (trimmed.startsWith('{')) {
        try {
          const msg = JSON.parse(trimmed) as { id?: number; ok?: boolean; audio?: string; error?: string };
          if (this.activeJob && msg.id === this.activeJob.id) {
            const job = this.activeJob;
            this.activeJob = null;
            clearTimeout(job.timer);
            if (msg.ok && msg.audio) {
              job.resolve({ ok: true, audioBase64: msg.audio, mimeType: 'audio/mpeg', engine: 'Edge Neural' });
            } else {
              job.resolve({ ok: false, error: String(msg.error || 'Edge TTS failed') });
            }
          }
        } catch {
          // ignore
        }
        this.pump();
      }
    });

    spawned.on('exit', () => {
      if (this.proc !== spawned) return;
      this.ready = false;
      this.proc = null;
      this.retryAfterMs = Date.now() + 15_000;
      this.flushAllWithError('Neural TTS worker exited');
    });
  }

  private flushAllWithError(msg: string): void {
    if (this.activeJob) {
      clearTimeout(this.activeJob.timer);
      this.activeJob.resolve({ ok: false, error: msg });
      this.activeJob = null;
    }
    while (this.queue.length) {
      const j = this.queue.shift()!;
      clearTimeout(j.timer);
      j.resolve({ ok: false, error: msg });
    }
  }

  private pump(): void {
    if (!this.ready || this.activeJob || !this.queue.length || !this.proc?.stdin.writable) return;
    const job = this.queue.shift()!;
    this.activeJob = job;
    try {
      this.proc.stdin.write(job.payload + '\n');
    } catch {
      clearTimeout(job.timer);
      this.activeJob = null;
      job.resolve({ ok: false, error: 'Failed writing to Edge TTS stdin' });
      this.pump();
    }
  }

  synthesize(
    cleanText: string,
    voice?: string,
    rate = '+4%'
  ): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; engine?: string; error?: string }> {
    if (Date.now() < this.retryAfterMs) {
      return Promise.resolve({ ok: false, error: 'Edge Neural TTS temporarily cooling down' });
    }
    this.ensureStarted();
    const safeRate = /^[+-]\d{1,2}%$/.test(rate) ? rate : '+4%';
    const chosenVoice = voice && /Neural$/i.test(voice) ? voice : DEFAULT_NEURAL_VOICE;
    const id = this.nextId++;
    const payload = JSON.stringify({ id, text: cleanText, voice: chosenVoice, rate: safeRate });

    return new Promise((resolve) => {
      const job: TtsJob = {
        id,
        payload,
        resolve,
        timer: setTimeout(() => {
          if (this.activeJob === job) {
            this.activeJob = null;
          } else {
            const idx = this.queue.indexOf(job);
            if (idx >= 0) this.queue.splice(idx, 1);
          }
          resolve({ ok: false, error: 'Edge Neural TTS timed out' });
          this.pump();
        }, 9000),
      };
      this.queue.push(job);
      this.pump();
    });
  }

  stop(): void {
    this.ready = false;
    this.flushAllWithError('Stopped');
    const p = this.proc;
    this.proc = null;
    killTree(p);
  }
}

/**
 * 100% Air-Gapped Offline British Neural TTS worker powered by Piper (`en_GB-alan-medium` ONNX).
 * Requires zero internet once the ~63MB voice file is downloaded via Settings!
 */
class LocalPiperTtsWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private retryAfterMs = 0;
  private nextId = 1;
  private queue: TtsJob[] = [];
  private activeJob: TtsJob | null = null;

  resetCooldown(): void {
    this.retryAfterMs = 0;
  }

  isInstalled(): boolean {
    return getPiperVoiceStatus().installed;
  }

  ensureStarted(): void {
    if (!this.isInstalled()) return;
    if (this.proc && !this.proc.killed) return;
    if (Date.now() < this.retryAfterMs) return;
    this.ready = false;

    const { modelPath } = getPiperVoiceStatus();
    const pyCode = [
      'import sys, io, wave, json, base64',
      'model_path = sys.argv[1]',
      'try:',
      '    from piper.voice import PiperVoice',
      '    voice = PiperVoice.load(model_path)',
      '    print("PIPER_READY", flush=True)',
      'except Exception as e:',
      '    print("PIPER_FATAL:" + str(e), flush=True)',
      '    sys.exit(1)',
      'for line in sys.stdin:',
      '    raw = line.strip()',
      '    if not raw:',
      '        continue',
      '    req_id = 0',
      '    try:',
      '        req = json.loads(raw)',
      '        req_id = int(req.get("id", 0))',
      '        text = str(req.get("text", "")).strip()',
      '        buf = io.BytesIO()',
      '        with wave.open(buf, "wb") as wf:',
      '            if hasattr(voice, "synthesize_wav"):',
      '                voice.synthesize_wav(text, wf)',
      '            else:',
      '                voice.synthesize(text, wf)',
      '        data = buf.getvalue()',
      '        print(json.dumps({"id": req_id, "ok": True, "audio": base64.b64encode(data).decode("ascii")}), flush=True)',
      '    except Exception as e:',
      '        print(json.dumps({"id": req_id, "ok": False, "error": str(e)}), flush=True)',
    ].join('\n');

    let spawned: ChildProcessWithoutNullStreams;
    try {
      spawned = spawn(
        'uv',
        ['run', '--python', '3.12', '--with', 'piper-tts', '--with', 'onnxruntime', 'python', '-u', '-c', pyCode, modelPath],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    } catch {
      this.retryAfterMs = Date.now() + 45_000;
      return;
    }

    this.proc = spawned;
    spawned.stderr.resume();

    spawned.on('error', () => {
      if (this.proc !== spawned) return;
      this.retryAfterMs = Date.now() + 45_000;
      this.ready = false;
      this.proc = null;
      this.flushAllWithError('Piper offline TTS spawn error');
    });

    const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.proc !== spawned) return;
      const trimmed = line.trim();
      if (trimmed === 'PIPER_READY') {
        this.ready = true;
        this.retryAfterMs = 0;
        this.pump();
        return;
      }
      if (trimmed.startsWith('PIPER_FATAL:')) {
        this.retryAfterMs = Date.now() + 60_000;
        this.ready = false;
        this.flushAllWithError(trimmed.slice('PIPER_FATAL:'.length));
        return;
      }
      if (trimmed.startsWith('{')) {
        try {
          const msg = JSON.parse(trimmed) as { id?: number; ok?: boolean; audio?: string; error?: string };
          if (this.activeJob && msg.id === this.activeJob.id) {
            const job = this.activeJob;
            this.activeJob = null;
            clearTimeout(job.timer);
            if (msg.ok && msg.audio) {
              job.resolve({ ok: true, audioBase64: msg.audio, mimeType: 'audio/wav', engine: 'Offline Piper British Neural' });
            } else {
              job.resolve({ ok: false, error: String(msg.error || 'Piper TTS failed') });
            }
          }
        } catch {
          // ignore
        }
        this.pump();
      }
    });

    spawned.on('exit', () => {
      if (this.proc !== spawned) return;
      this.ready = false;
      this.proc = null;
      this.retryAfterMs = Date.now() + 20_000;
      this.flushAllWithError('Piper worker exited');
    });
  }

  private flushAllWithError(msg: string): void {
    if (this.activeJob) {
      clearTimeout(this.activeJob.timer);
      this.activeJob.resolve({ ok: false, error: msg });
      this.activeJob = null;
    }
    while (this.queue.length) {
      const j = this.queue.shift()!;
      clearTimeout(j.timer);
      j.resolve({ ok: false, error: msg });
    }
  }

  private pump(): void {
    if (!this.ready || this.activeJob || !this.queue.length || !this.proc?.stdin.writable) return;
    const job = this.queue.shift()!;
    this.activeJob = job;
    try {
      this.proc.stdin.write(job.payload + '\n');
    } catch {
      clearTimeout(job.timer);
      this.activeJob = null;
      job.resolve({ ok: false, error: 'Failed writing to Piper stdin' });
      this.pump();
    }
  }

  synthesize(cleanText: string): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; engine?: string; error?: string }> {
    if (!this.isInstalled()) {
      return Promise.resolve({ ok: false, error: 'Offline Piper voice not downloaded yet.' });
    }
    if (Date.now() < this.retryAfterMs) {
      return Promise.resolve({ ok: false, error: 'Piper offline TTS cooling down.' });
    }
    this.ensureStarted();
    const id = this.nextId++;
    const payload = JSON.stringify({ id, text: cleanText });

    return new Promise((resolve) => {
      const job: TtsJob = {
        id,
        payload,
        resolve,
        timer: setTimeout(() => {
          if (this.activeJob === job) {
            this.activeJob = null;
          } else {
            const idx = this.queue.indexOf(job);
            if (idx >= 0) this.queue.splice(idx, 1);
          }
          resolve({ ok: false, error: 'Piper offline TTS timed out' });
          this.pump();
        }, 12000),
      };
      this.queue.push(job);
      this.pump();
    });
  }

  stop(): void {
    this.ready = false;
    this.flushAllWithError('Stopped');
    const p = this.proc;
    this.proc = null;
    killTree(p);
  }
}

const edgeWorker = new EdgeNeuralTtsWorker();
const piperWorker = new LocalPiperTtsWorker();

export function prewarmNeuralTts(): void {
  edgeWorker.ensureStarted();
  if (piperWorker.isInstalled()) {
    piperWorker.ensureStarted();
  }
}

export async function synthesizeNeuralTts(
  text: string,
  voice?: string,
  engine: 'auto' | 'edge' | 'piper' | 'sapi' = 'auto',
  speed?: number
): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; engine?: string; error?: string }> {
  const cleanText = sanitizeSpeechText(text, 900);
  if (!cleanText) return { ok: false, error: 'Empty text' };
  if (engine === 'sapi') return { ok: false, error: 'SAPI explicitly selected' };

  const clampedSpeed = typeof speed === 'number' && Number.isFinite(speed)
    ? Math.max(0.8, Math.min(1.55, speed))
    : 1.04;
  const pctDelta = Math.round((clampedSpeed - 1) * 100);
  const edgeRate = `${pctDelta >= 0 ? '+' : ''}${pctDelta}%`;

  // Explicit air-gapped Piper mode
  if (engine === 'piper' || voice === PIPER_VOICE_ID) {
    const piperRes = await piperWorker.synthesize(cleanText);
    if (piperRes.ok) return piperRes;
    if (engine === 'piper') return piperRes;
  }

  // Primary Edge Neural ($0 natural British)
  const edgeRes = await edgeWorker.synthesize(cleanText, voice, edgeRate);
  if (edgeRes.ok) return edgeRes;

  // Automatic air-gapped fallback to Offline Piper British Neural if downloaded!
  if (engine !== 'edge' && piperWorker.isInstalled()) {
    const piperFallback = await piperWorker.synthesize(cleanText);
    if (piperFallback.ok) return piperFallback;
  }

  return edgeRes;
}

export function stopNeuralTts(): void {
  edgeWorker.stop();
  piperWorker.stop();
}
