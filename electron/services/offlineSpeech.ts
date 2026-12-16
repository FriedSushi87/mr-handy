import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

interface PendingJob {
  resolve: (res: { ok: boolean; text: string; error?: string }) => void;
  timer: NodeJS.Timeout;
  wavPath: string;
}

/**
 * Wraps raw 16kHz 16-bit LE mono PCM bytes with a standard 44-byte RIFF/WAVE header.
 */
function pcm16kToWavBuffer(pcmBytes: Buffer): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBytes.length;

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

  return Buffer.concat([header, pcmBytes]);
}

/**
 * Pre-warmed 100% offline Windows Speech Recognition worker.
 * Properly uses a fresh recognition pass per WAV file and handles EOF cleanly
 * without triggering System.Speech's InvalidOperationException on exhausted wave streams.
 */
class OfflineSpeechWorker {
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
        # Normal wave-stream EOF after first/final utterance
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
            job.resolve({ ok: true, text: trimmed.slice(7).trim() });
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

  transcribePcm16k(base64Pcm16k: string): Promise<{ ok: boolean; text: string; error?: string }> {
    this.ensureStarted();
    const pcmBytes = Buffer.from(base64Pcm16k, 'base64');
    if (pcmBytes.length < 3200) {
      return Promise.resolve({ ok: true, text: '' });
    }

    const wavPath = path.join(
      os.tmpdir(),
      `aura-stt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`
    );
    fs.writeFileSync(wavPath, pcm16kToWavBuffer(pcmBytes));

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

const worker = new OfflineSpeechWorker();

export function prewarmOfflineSpeech(): void {
  worker.ensureStarted();
}

export function transcribeOfflinePcm16k(
  base64Pcm16k: string
): Promise<{ ok: boolean; text: string; error?: string }> {
  return worker.transcribePcm16k(base64Pcm16k);
}

export function stopOfflineSpeech(): void {
  worker.stop();
}
