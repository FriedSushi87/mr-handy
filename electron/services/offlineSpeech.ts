import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

interface PendingJob {
  resolve: (res: { ok: boolean; text: string; engine?: string; error?: string }) => void;
  timer: NodeJS.Timeout;
  wavPath: string;
}

/**
 * Wraps raw 16kHz 16-bit LE mono PCM bytes with a standard 44-byte RIFF/WAVE header,
 * plus 250ms leading and 350ms trailing silence padding so recognizers never clip start/end syllables.
 */
function pcm16kToWavBuffer(pcmBytes: Buffer): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  const leadSilence = Buffer.alloc(Math.round(sampleRate * 0.25) * blockAlign);
  const trailSilence = Buffer.alloc(Math.round(sampleRate * 0.35) * blockAlign);
  const padded = Buffer.concat([leadSilence, pcmBytes, trailSilence]);
  const dataSize = padded.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, padded]);
}

/**
 * Primary 100% Local Neural Whisper STT worker via `uv` + `faster-whisper` (base.en, int8 CPU).
 * Zero API cost, nails band names/proper nouns ("Nickelback", "Ott", etc.), ~0.3-0.6s per utterance.
 */
class LocalWhisperWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private failed = false;
  private queue: PendingJob[] = [];
  private activeJob: PendingJob | null = null;

  isReady(): boolean {
    return this.ready && !this.failed && Boolean(this.proc && !this.proc.killed);
  }

  ensureStarted(): void {
    if (this.failed || (this.proc && !this.proc.killed)) return;
    this.ready = false;

    const pyCode = [
      'import sys, os, wave, numpy as np',
      'os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"',
      'try:',
      '    from faster_whisper import WhisperModel',
      '    model = WhisperModel("base.en", device="cpu", compute_type="int8", cpu_threads=4)',
      '    print("WHISPER_READY", flush=True)',
      'except Exception as e:',
      '    print("WHISPER_FATAL:" + str(e), flush=True)',
      '    sys.exit(1)',
      'for line in sys.stdin:',
      '    wav_path = line.strip()',
      '    if not wav_path:',
      '        continue',
      '    try:',
      '        with wave.open(wav_path, "rb") as wf:',
      '            raw = wf.readframes(wf.getnframes())',
      '        arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0',
      '        segs, _ = model.transcribe(arr, language="en", beam_size=1, best_of=1, condition_on_previous_text=False, no_speech_threshold=0.65)',
      '        text = " ".join((s.text or "").strip() for s in segs).strip()',
      '        print("WHISPER_OK:" + text.replace("\\n", " "), flush=True)',
      '    except Exception as e:',
      '        print("WHISPER_ERR:" + str(e).replace("\\n", " "), flush=True)',
    ].join('\n');

    try {
      this.proc = spawn(
        'uv',
        ['run', '--python', '3.12', '--with', 'faster-whisper', 'python', '-u', '-c', pyCode],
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
      if (trimmed === 'WHISPER_READY') {
        this.ready = true;
        this.pump();
        return;
      }
      if (trimmed.startsWith('WHISPER_FATAL:')) {
        this.failed = true;
        this.ready = false;
        return;
      }
      if (trimmed.startsWith('WHISPER_OK:') || trimmed.startsWith('WHISPER_ERR:')) {
        const job = this.activeJob;
        this.activeJob = null;
        if (job) {
          clearTimeout(job.timer);
          try {
            fs.unlinkSync(job.wavPath);
          } catch {
            // ignore
          }
          if (trimmed.startsWith('WHISPER_OK:')) {
            job.resolve({ ok: true, text: trimmed.slice('WHISPER_OK:'.length).trim(), engine: 'Local Whisper' });
          } else {
            job.resolve({ ok: false, text: '', error: trimmed.slice('WHISPER_ERR:'.length).trim() });
          }
        }
        this.pump();
      }
    });

    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
      if (this.activeJob) {
        clearTimeout(this.activeJob.timer);
        this.activeJob.resolve({ ok: false, text: '', error: 'Local Whisper worker exited' });
        this.activeJob = null;
      }
    });
  }

  private pump(): void {
    if (!this.ready || this.activeJob || !this.queue.length || !this.proc?.stdin.writable) return;
    const job = this.queue.shift()!;
    this.activeJob = job;
    this.proc.stdin.write(job.wavPath + '\n');
  }

  transcribeWavFile(wavPath: string): Promise<{ ok: boolean; text: string; engine?: string; error?: string }> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          fs.unlinkSync(wavPath);
        } catch {
          // ignore
        }
        if (this.activeJob?.wavPath === wavPath) this.activeJob = null;
        resolve({ ok: false, text: '', error: 'Local Whisper transcription timed out' });
      }, 22000);

      this.queue.push({ resolve, timer, wavPath });
      this.pump();
    });
  }

  stop(): void {
    this.ready = false;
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

/**
 * Fallback 100% offline Windows Speech Recognition worker (zero external deps).
 * Used immediately on startup while Local Whisper warms up, or on machines without `uv`.
 */
class WindowsSapiWorker {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private queue: PendingJob[] = [];
  private activeJob: PendingJob | null = null;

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
  $wavPath = [Console]::In.ReadLine()
  if ($null -eq $wavPath) { break }
  $wavPath = $wavPath.Trim()
  if (-not $wavPath) { continue }
  try {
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
    [Console]::Out.WriteLine("STT_OK:" + $joined)
  } catch {
    try { $rec.SetInputToNull() } catch {}
    [Console]::Out.WriteLine("STT_ERR:" + $_.Exception.Message)
  }
  [Console]::Out.Flush()
}
$rec.Dispose()
`.trim();

    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (trimmed === 'STT_READY') {
        this.ready = true;
        this.pump();
        return;
      }
      if (trimmed.startsWith('STT_OK:') || trimmed.startsWith('STT_ERR:')) {
        const job = this.activeJob;
        this.activeJob = null;
        if (job) {
          clearTimeout(job.timer);
          try {
            fs.unlinkSync(job.wavPath);
          } catch {
            // ignore
          }
          if (trimmed.startsWith('STT_OK:')) {
            job.resolve({ ok: true, text: trimmed.slice(7).trim(), engine: 'Windows Speech' });
          } else {
            job.resolve({ ok: false, text: '', error: trimmed.slice(8).trim() });
          }
        }
        this.pump();
      }
    });

    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
      if (this.activeJob) {
        clearTimeout(this.activeJob.timer);
        this.activeJob.resolve({ ok: false, text: '', error: 'Offline STT worker exited' });
        this.activeJob = null;
      }
    });
  }

  private pump(): void {
    if (!this.ready || this.activeJob || !this.queue.length || !this.proc?.stdin.writable) return;
    const job = this.queue.shift()!;
    this.activeJob = job;
    this.proc.stdin.write(job.wavPath + '\n');
  }

  transcribeWavFile(wavPath: string): Promise<{ ok: boolean; text: string; engine?: string; error?: string }> {
    this.ensureStarted();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          fs.unlinkSync(wavPath);
        } catch {
          // ignore
        }
        if (this.activeJob?.wavPath === wavPath) this.activeJob = null;
        resolve({ ok: false, text: '', error: 'Offline transcription timed out' });
      }, 20000);

      this.queue.push({ resolve, timer, wavPath });
      this.pump();
    });
  }

  stop(): void {
    this.ready = false;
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

const whisperWorker = new LocalWhisperWorker();
const sapiWorker = new WindowsSapiWorker();

export function prewarmOfflineSpeech(): void {
  whisperWorker.ensureStarted();
  sapiWorker.ensureStarted();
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

  const wavPath = path.join(
    os.tmpdir(),
    `aura-stt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`
  );
  fs.writeFileSync(wavPath, pcm16kToWavBuffer(pcmBytes));

  if (whisperWorker.isReady()) {
    return whisperWorker.transcribeWavFile(wavPath);
  }
  whisperWorker.ensureStarted();
  return sapiWorker.transcribeWavFile(wavPath);
}

export function stopOfflineSpeech(): void {
  whisperWorker.stop();
  sapiWorker.stop();
}
