import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import readline from 'node:readline';

export const DEFAULT_NEURAL_VOICE = 'en-GB-RyanNeural';

export const NEURAL_VOICE_PRESETS = [
  { id: 'en-GB-RyanNeural', label: 'British Gentleman — Ryan (Neural $0, Recommended)' },
  { id: 'en-GB-ThomasNeural', label: 'British Classic Butler — Thomas (Neural $0)' },
  { id: 'en-GB-SoniaNeural', label: 'British Refined — Sonia (Neural $0)' },
  { id: 'en-US-GuyNeural', label: 'American Warm — Guy (Neural $0)' },
  { id: 'en-US-AriaNeural', label: 'American Crisp — Aria (Neural $0)' },
  { id: 'en-AU-WilliamNeural', label: 'Australian — William (Neural $0)' },
];

interface TtsJob {
  payload: string;
  resolve: (res: { ok: boolean; audioBase64?: string; mimeType?: string; error?: string }) => void;
  timer: NodeJS.Timeout;
}

/**
 * Pre-warmed $0 Microsoft Edge Neural TTS worker via `uv` + `edge-tts` (>=7.3).
 * Synthesizes natural British butler voices (en-GB-RyanNeural / en-GB-ThomasNeural) in ~300ms
 * with zero API key needed, and cleanly signals fallback to local SAPI when offline.
 */
class NeuralTtsWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private failed = false;
  private queue: TtsJob[] = [];
  private activeJob: TtsJob | null = null;

  ensureStarted(): void {
    if (this.failed || (this.proc && !this.proc.killed)) return;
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
      'for line in sys.stdin:',
      '    raw = line.strip()',
      '    if not raw:',
      '        continue',
      '    try:',
      '        req = json.loads(raw)',
      '        data = asyncio.run(synth(req.get("text", ""), req.get("voice", "en-GB-RyanNeural"), req.get("rate", "+4%")))',
      '        if not data:',
      '            print("TTS_ERR:empty audio", flush=True)',
      '        else:',
      '            print("TTS_OK:" + base64.b64encode(data).decode("ascii"), flush=True)',
      '    except Exception as e:',
      '        print("TTS_ERR:" + str(e).replace("\\n", " "), flush=True)',
    ].join('\n');

    try {
      this.proc = spawn(
        'uv',
        ['run', '--python', '3.12', '--with', 'edge-tts', 'python', '-u', '-c', pyCode],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
    } catch {
      this.failed = true;
      return;
    }

    this.proc.on('error', () => {
      this.failed = true;
      this.ready = false;
      this.proc = null;
    });

    const rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (trimmed === 'TTS_READY') {
        this.ready = true;
        this.pump();
        return;
      }
      if (trimmed.startsWith('TTS_FATAL:')) {
        this.failed = true;
        this.ready = false;
        this.flushAllWithError(trimmed.slice('TTS_FATAL:'.length));
        return;
      }
      if (trimmed.startsWith('TTS_OK:') || trimmed.startsWith('TTS_ERR:')) {
        const job = this.activeJob;
        this.activeJob = null;
        if (job) {
          clearTimeout(job.timer);
          if (trimmed.startsWith('TTS_OK:')) {
            job.resolve({
              ok: true,
              audioBase64: trimmed.slice('TTS_OK:'.length),
              mimeType: 'audio/mpeg',
            });
          } else {
            job.resolve({ ok: false, error: trimmed.slice('TTS_ERR:'.length) });
          }
        }
        this.pump();
      }
    });

    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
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
    this.proc.stdin.write(job.payload + '\n');
  }

  synthesize(
    text: string,
    voice?: string,
    rate = '+4%'
  ): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; error?: string }> {
    const cleanText = String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[*_`#>\[\]]/g, '')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 900);

    if (!cleanText) {
      return Promise.resolve({ ok: false, error: 'Empty text' });
    }
    if (this.failed) {
      return Promise.resolve({ ok: false, error: 'Neural TTS unavailable' });
    }
    this.ensureStarted();

    const chosenVoice = voice && /Neural$/i.test(voice) ? voice : DEFAULT_NEURAL_VOICE;
    const payload = JSON.stringify({ text: cleanText, voice: chosenVoice, rate });

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.activeJob?.payload === payload) this.activeJob = null;
        resolve({ ok: false, error: 'Neural TTS timed out' });
      }, 9000);

      this.queue.push({ payload, resolve, timer });
      this.pump();
    });
  }

  stop(): void {
    this.ready = false;
    this.flushAllWithError('Stopped');
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
    }
    this.proc = null;
  }
}

const worker = new NeuralTtsWorker();

export function prewarmNeuralTts(): void {
  worker.ensureStarted();
}

export function synthesizeNeuralTts(
  text: string,
  voice?: string
): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; error?: string }> {
  return worker.synthesize(text, voice);
}

export function stopNeuralTts(): void {
  worker.stop();
}
