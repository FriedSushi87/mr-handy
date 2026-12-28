import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

interface PendingWhisperJob {
  id: number;
  pcmB64: string;
  resolve: (res: { ok: boolean; text: string; engine?: string; error?: string }) => void;
  timer: NodeJS.Timeout;
}

interface PendingSapiJob {
  id: number;
  wavPath: string;
  resolve: (res: { ok: boolean; text: string; engine?: string; error?: string }) => void;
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
 * Ensures even byte count (16-bit PCM) and adds 250ms lead + 350ms trail silence.
 */
function padPcm16k(pcmBytes: Buffer): Buffer {
  const evenBytes = pcmBytes.length % 2 === 1 ? pcmBytes.subarray(0, pcmBytes.length - 1) : pcmBytes;
  const leadSilence = Buffer.alloc(Math.round(16000 * 0.25) * 2);
  const trailSilence = Buffer.alloc(Math.round(16000 * 0.35) * 2);
  return Buffer.concat([leadSilence, evenBytes, trailSilence]);
}

function pcm16kToWavBuffer(pcmBytes: Buffer): Buffer {
  const padded = padPcm16k(pcmBytes);
  const dataSize = padded.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, padded]);
}

/**
 * Primary 100% Local Neural Whisper STT worker via `uv` + `faster-whisper` (base.en, int8 CPU).
 * - Zero-disk stdin base64 PCM streaming (eliminates %TEMP% WAV files & Defender scan latency!)
 * - Request-ID correlation (timeouts can never deliver stale transcripts to the next utterance)
 * - Drains stderr so HuggingFace tqdm download logs never deadlock Windows pipes
 * - Auto-retires SAPI fallback once ready (saves ~80MB RAM) and retries after cooldown instead of latching failed forever
 */
class LocalWhisperWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private retryAfterMs = 0;
  private nextId = 1;
  private queue: PendingWhisperJob[] = [];
  private activeJob: PendingWhisperJob | null = null;
  private onReadyCb: (() => void) | null = null;

  onReady(cb: () => void): void {
    this.onReadyCb = cb;
  }

  isReady(): boolean {
    return this.ready && Boolean(this.proc && !this.proc.killed);
  }

  ensureStarted(): void {
    if (this.proc && !this.proc.killed) return;
    if (Date.now() < this.retryAfterMs) return;
    this.ready = false;

    const pyCode = [
      'import sys, os, json, base64, numpy as np',
      'os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"',
      'try:',
      '    from faster_whisper import WhisperModel',
      '    model = WhisperModel("base.en", device="cpu", compute_type="int8", cpu_threads=4)',
      '    print("WHISPER_READY", flush=True)',
      'except Exception as e:',
      '    print("WHISPER_FATAL:" + str(e), flush=True)',
      '    sys.exit(1)',
      'for line in sys.stdin:',
      '    raw_line = line.strip()',
      '    if not raw_line:',
      '        continue',
      '    req_id = 0',
      '    try:',
      '        req = json.loads(raw_line)',
      '        req_id = int(req.get("id", 0))',
      '        raw = base64.b64decode(req.get("pcm", ""))',
      '        if len(raw) % 2 == 1:',
      '            raw = raw[:-1]',
      '        arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0',
      '        segs, _ = model.transcribe(arr, language="en", beam_size=1, best_of=1, condition_on_previous_text=False, no_speech_threshold=0.65)',
      '        text = " ".join((s.text or "").strip() for s in segs).strip()',
      '        print(json.dumps({"id": req_id, "ok": True, "text": text}), flush=True)',
      '    except Exception as e:',
      '        print(json.dumps({"id": req_id, "ok": False, "error": str(e)}), flush=True)',
    ].join('\n');

    let spawned: ChildProcessWithoutNullStreams;
    try {
      spawned = spawn(
        'uv',
        ['run', '--python', '3.12', '--with', 'faster-whisper', 'python', '-u', '-c', pyCode],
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
    // CRITICAL on Windows: drain stderr so uv/HuggingFace tqdm progress never deadlocks the pipe
    spawned.stderr.resume();

    spawned.on('error', () => {
      if (this.proc !== spawned) return;
      this.retryAfterMs = Date.now() + 45_000;
      this.ready = false;
      this.proc = null;
      this.flushAllWithError('Local Whisper unavailable');
    });

    const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.proc !== spawned) return;
      const trimmed = line.trim();
      if (trimmed === 'WHISPER_READY') {
        this.ready = true;
        this.retryAfterMs = 0;
        this.onReadyCb?.();
        this.pump();
        return;
      }
      if (trimmed.startsWith('WHISPER_FATAL:')) {
        this.retryAfterMs = Date.now() + 60_000;
        this.ready = false;
        this.flushAllWithError(trimmed.slice('WHISPER_FATAL:'.length));
        return;
      }
      if (trimmed.startsWith('{')) {
        try {
          const msg = JSON.parse(trimmed) as { id?: number; ok?: boolean; text?: string; error?: string };
          if (this.activeJob && msg.id === this.activeJob.id) {
            const job = this.activeJob;
            this.activeJob = null;
            clearTimeout(job.timer);
            if (msg.ok) {
              job.resolve({ ok: true, text: String(msg.text || '').trim(), engine: 'Local Whisper' });
            } else {
              job.resolve({ ok: false, text: '', error: String(msg.error || 'Whisper error') });
            }
          }
        } catch {
          // ignore non-protocol JSON
        }
        this.pump();
      }
    });

    spawned.on('exit', () => {
      if (this.proc !== spawned) return;
      this.ready = false;
      this.proc = null;
      this.retryAfterMs = Date.now() + 15_000;
      this.flushAllWithError('Local Whisper worker exited');
    });
  }

  private flushAllWithError(error: string): void {
    if (this.activeJob) {
      clearTimeout(this.activeJob.timer);
      this.activeJob.resolve({ ok: false, text: '', error });
      this.activeJob = null;
    }
    while (this.queue.length) {
      const j = this.queue.shift()!;
      clearTimeout(j.timer);
      j.resolve({ ok: false, text: '', error });
    }
  }

  private pump(): void {
    if (!this.ready || this.activeJob || !this.queue.length || !this.proc?.stdin.writable) return;
    const job = this.queue.shift()!;
    this.activeJob = job;
    try {
      this.proc.stdin.write(JSON.stringify({ id: job.id, pcm: job.pcmB64 }) + '\n');
    } catch {
      clearTimeout(job.timer);
      this.activeJob = null;
      job.resolve({ ok: false, text: '', error: 'Failed writing audio to Whisper stdin' });
      this.pump();
    }
  }

  transcribePcm(pcmBytes: Buffer): Promise<{ ok: boolean; text: string; engine?: string; error?: string }> {
    const id = this.nextId++;
    const paddedB64 = padPcm16k(pcmBytes).toString('base64');
    return new Promise((resolve) => {
      const job: PendingWhisperJob = {
        id,
        pcmB64: paddedB64,
        resolve,
        timer: setTimeout(() => {
          if (this.activeJob === job) {
            this.activeJob = null;
          } else {
            const idx = this.queue.indexOf(job);
            if (idx >= 0) this.queue.splice(idx, 1);
          }
          resolve({ ok: false, text: '', error: 'Local Whisper transcription timed out' });
          this.pump();
        }, 22000),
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
 * Fallback 100% offline Windows Speech Recognition worker (zero external deps).
 * Automatically retired once Local Whisper boots to free ~80MB RAM.
 */
class WindowsSapiWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private nextId = 1;
  private queue: PendingSapiJob[] = [];
  private activeJob: PendingSapiJob | null = null;

  ensureStarted(): void {
    if (this.proc && !this.proc.killed) return;
    this.ready = false;

    const script = `
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
[Console]::Out.WriteLine("STT_READY")
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if (-not $line) { continue }
  $reqId = 0
  try {
    $req = $line | ConvertFrom-Json
    $reqId = [int]$req.id
    $wavPath = [string]$req.wav
    $rec.SetInputToWaveFile($wavPath)
    $parts = New-Object System.Collections.Generic.List[string]
    for ($i = 0; $i -lt 16; $i++) {
      try {
        $res = $rec.Recognize()
        if ($null -eq $res) { break }
        if ($res.Text) { $parts.Add($res.Text) }
      } catch [System.InvalidOperationException] {
        break
      }
    }
    try { $rec.SetInputToNull() } catch {}
    $joined = ($parts -join " ").Trim()
    $out = @{ id = $reqId; ok = $true; text = $joined } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($out)
  } catch {
    try { $rec.SetInputToNull() } catch {}
    $out = @{ id = $reqId; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($out)
  }
  [Console]::Out.Flush()
}
$rec.Dispose()
`.trim();

    if (process.platform !== 'win32') {
      this.flushAllWithError('Windows SAPI fallback is unavailable on Linux — install faster-whisper for offline STT.');
      return;
    }

    const spawned = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = spawned;
    spawned.stderr.resume();

    spawned.on('error', () => {
      if (this.proc !== spawned) return;
      this.ready = false;
      this.proc = null;
      this.flushAllWithError('Windows SAPI spawn error');
    });

    const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.proc !== spawned) return;
      const trimmed = line.trim();
      if (trimmed === 'STT_READY') {
        this.ready = true;
        this.pump();
        return;
      }
      if (trimmed.startsWith('{')) {
        try {
          const msg = JSON.parse(trimmed) as { id?: number; ok?: boolean; text?: string; error?: string };
          if (this.activeJob && msg.id === this.activeJob.id) {
            const job = this.activeJob;
            this.activeJob = null;
            clearTimeout(job.timer);
            void fs.promises.unlink(job.wavPath).catch(() => {});
            if (msg.ok) {
              job.resolve({ ok: true, text: String(msg.text || '').trim(), engine: 'Windows Speech' });
            } else {
              job.resolve({ ok: false, text: '', error: String(msg.error || 'SAPI error') });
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
      this.flushAllWithError('Offline STT worker exited');
    });
  }

  private flushAllWithError(error: string): void {
    if (this.activeJob) {
      clearTimeout(this.activeJob.timer);
      void fs.promises.unlink(this.activeJob.wavPath).catch(() => {});
      this.activeJob.resolve({ ok: false, text: '', error });
      this.activeJob = null;
    }
    while (this.queue.length) {
      const j = this.queue.shift()!;
      clearTimeout(j.timer);
      void fs.promises.unlink(j.wavPath).catch(() => {});
      j.resolve({ ok: false, text: '', error });
    }
  }

  private pump(): void {
    if (!this.ready || this.activeJob || !this.queue.length || !this.proc?.stdin.writable) return;
    const job = this.queue.shift()!;
    this.activeJob = job;
    try {
      this.proc.stdin.write(JSON.stringify({ id: job.id, wav: job.wavPath }) + '\n');
    } catch {
      clearTimeout(job.timer);
      this.activeJob = null;
      void fs.promises.unlink(job.wavPath).catch(() => {});
      job.resolve({ ok: false, text: '', error: 'Failed writing to SAPI stdin' });
      this.pump();
    }
  }

  async transcribePcm(pcmBytes: Buffer): Promise<{ ok: boolean; text: string; engine?: string; error?: string }> {
    this.ensureStarted();
    const wavPath = path.join(
      os.tmpdir(),
      `aura-stt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`
    );
    await fs.promises.writeFile(wavPath, pcm16kToWavBuffer(pcmBytes));
    const id = this.nextId++;

    return new Promise((resolve) => {
      const job: PendingSapiJob = {
        id,
        wavPath,
        resolve,
        timer: setTimeout(() => {
          if (this.activeJob === job) {
            this.activeJob = null;
          } else {
            const idx = this.queue.indexOf(job);
            if (idx >= 0) this.queue.splice(idx, 1);
          }
          void fs.promises.unlink(wavPath).catch(() => {});
          resolve({ ok: false, text: '', error: 'Offline transcription timed out' });
          this.pump();
        }, 20000),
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

const whisperWorker = new LocalWhisperWorker();
const sapiWorker = new WindowsSapiWorker();

// Once Local Whisper finishes warming up, retire the SAPI PowerShell fallback to free ~80MB RAM
whisperWorker.onReady(() => {
  sapiWorker.stop();
});

export function prewarmOfflineSpeech(): void {
  whisperWorker.ensureStarted();
}

export function isLocalWhisperReady(): boolean {
  return whisperWorker.isReady();
}

export async function transcribeOfflinePcm16k(
  base64Pcm16k: string
): Promise<{ ok: boolean; text: string; engine?: string; error?: string }> {
  const pcmBytes = Buffer.from(base64Pcm16k, 'base64');
  if (pcmBytes.length < 3200) {
    return { ok: true, text: '' };
  }

  if (whisperWorker.isReady()) {
    return whisperWorker.transcribePcm(pcmBytes);
  }
  whisperWorker.ensureStarted();
  return sapiWorker.transcribePcm(pcmBytes);
}

export function stopOfflineSpeech(): void {
  whisperWorker.stop();
  sapiWorker.stop();
}
