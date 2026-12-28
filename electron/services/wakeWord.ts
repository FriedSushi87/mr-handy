import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import readline from 'node:readline';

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
 * 100% Local ($0 API cost) Windows Wake-Word Listener ("Hey Handy").
 * - Uses asynchronous `RecognizeAsync(Multiple)` (no 4-second synchronous boundary clipping!)
 * - Actually releases the Windows microphone (`RecognizeAsyncCancel` + `SetInputToNull`) when paused,
 *   fixing Bluetooth headset HFP call-mode degradation and eliminating mic contention during PTT/Live!
 * - Respects custom wake phrases exclusively when changed from default.
 */
export class LocalWakeWordEngine extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private active = false;
  private paused = false;
  private lastTriggerMs = 0;
  private phrase = 'Hey Handy';

  start(customPhrase?: string, minConfidence = 0.84): boolean {
    this.stop();
    if (process.platform !== 'win32') {
      // Windows SAPI wake-word is Windows-only; Linux uses hotkey/Auto hands-free cleanly without spawning powershell.exe
      this.active = false;
      return false;
    }
    const rawClean = String(customPhrase || 'Hey Handy')
      .replace(/[^a-zA-Z0-9\s'-]/g, '')
      .trim()
      .slice(0, 32);
    // Reject punctuation-only phrases (e.g. "---" or "'''") which crash SAPI Choices.Add()
    const clean = /[a-zA-Z0-9]/.test(rawClean) ? rawClean : 'Hey Handy';
    this.phrase = clean;

    const clampedConf = Math.max(0.55, Math.min(0.96, Number(minConfidence) || 0.84));
    const confThreshold = Math.max(0.48, clampedConf - 0.12).toFixed(2);
    const dictConfThreshold = Math.max(0.40, clampedConf - 0.25).toFixed(2);
    const noiseWeight = Math.max(0.10, Math.min(0.38, 0.10 + ((clampedConf - 0.6) / 0.35) * 0.28)).toFixed(2);

    const isDefaultHandy = /^(hey|ok|okay)\s+(mr\.?\s+|mister\s+)?handy$/i.test(this.phrase);
    const variants = isDefaultHandy
      ? Array.from(new Set([this.phrase, 'Hey Handy', 'Hey Mister Handy', 'Okay Handy', 'OK Handy']))
      : [this.phrase];

    const psChoices = variants.map((v) => `'${v.replace(/'/g, "''")}'`).join(',');
    const escapedCustomRegex = this.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const wakeRegex = isDefaultHandy
      ? `(?i)\\b((hey|okay|ok)\\s+(mister\\s+|mr\\.?\\s+)?handy|${escapedCustomRegex})\\b`
      : `(?i)\\b(${escapedCustomRegex})\\b`;

    const script = `
Add-Type -AssemblyName System.Speech
$rec = $null
try {
  $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
  $choices = New-Object System.Speech.Recognition.Choices
  foreach ($p in @(${psChoices})) { $choices.Add($p) }
  $gb = New-Object System.Speech.Recognition.GrammarBuilder
  $gb.Append($choices)
  $grammar = New-Object System.Speech.Recognition.Grammar($gb)
  $grammar.Name = 'wake'
  $grammar.Priority = 10
  $grammar.Weight = 1.0
  $rec.LoadGrammar($grammar)

  $noiseGrammar = New-Object System.Speech.Recognition.DictationGrammar
  $noiseGrammar.Name = 'noise'
  $noiseGrammar.Weight = ${noiseWeight}
  $rec.LoadGrammar($noiseGrammar)

  $rec.BabbleTimeout = [TimeSpan]::FromSeconds(0)
  $rec.InitialSilenceTimeout = [TimeSpan]::FromSeconds(0)
  $rec.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(320)
  $rec.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(420)

  $script:isPaused = $false
  $script:isRecognizing = $false
  $confT = [double]${confThreshold}
  $dictT = [double]${dictConfThreshold}
  $wRe = '${wakeRegex.replace(/'/g, "''")}'

  $null = Register-ObjectEvent -InputObject $rec -EventName RecognizeCompleted -Action {
    $script:isRecognizing = $false
  }

  $null = Register-ObjectEvent -InputObject $rec -EventName SpeechRecognized -Action {
    if ($script:isPaused) { return }
    $res = $EventArgs.Result
    if ($null -eq $res -or $null -eq $res.Grammar) { return }
    if ($res.Grammar.Name -eq 'wake' -and $res.Confidence -ge $confT) {
      $payload = @{ text = [string]$res.Text; conf = [math]::Round($res.Confidence, 2) } | ConvertTo-Json -Compress
      [Console]::Out.WriteLine("WAKE_HIT:" + $payload)
      [Console]::Out.Flush()
    } elseif ($res.Grammar.Name -eq 'noise' -and $res.Confidence -ge $dictT -and $res.Text -match $wRe) {
      $payload = @{ text = [string]$res.Text; conf = [math]::Round($res.Confidence, 2) } | ConvertTo-Json -Compress
      [Console]::Out.WriteLine("WAKE_HIT:" + $payload)
      [Console]::Out.Flush()
    }
  }

  $rec.SetInputToDefaultAudioDevice()
  $script:isRecognizing = $true
  $rec.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)

  [Console]::Out.WriteLine("WAKE_READY")
  [Console]::Out.Flush()

  while ($true) {
    $cmd = [Console]::In.ReadLine()
    if ($null -eq $cmd) { break }
    $cmd = $cmd.Trim().ToUpperInvariant()
    if ($cmd -eq "PAUSE" -and -not $script:isPaused) {
      $script:isPaused = $true
      try { $rec.RecognizeAsyncCancel() } catch {}
      for ($w = 0; $w -lt 15 -and $script:isRecognizing; $w++) {
        Start-Sleep -Milliseconds 30
      }
      if (-not $script:isRecognizing) {
        try { $rec.SetInputToNull() } catch {}
      }
    } elseif ($cmd -eq "RESUME" -and $script:isPaused) {
      $script:isPaused = $false
      try {
        if ($script:isRecognizing) {
          # Recognizer was still active from a rapid pause/resume; keep listening cleanly without crashing SetInputToDefaultAudioDevice!
        } else {
          $rec.SetInputToDefaultAudioDevice()
          $script:isRecognizing = $true
          $rec.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
        }
      } catch {
        [Console]::Out.WriteLine("WAKE_ERR:" + $_.Exception.Message)
        [Console]::Out.Flush()
      }
    } elseif ($cmd -eq "QUIT") {
      break
    }
  }
} catch {
  [Console]::Out.WriteLine("WAKE_ERR:" + $_.Exception.Message)
  [Console]::Out.Flush()
} finally {
  if ($rec) {
    try { $rec.RecognizeAsyncCancel() } catch {}
    try { $rec.SetInputToNull() } catch {}
    try { $rec.Dispose() } catch {}
  }
}
`.trim();

    const spawned = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc = spawned;
    spawned.stderr.resume();

    spawned.on('error', (err) => {
      if (this.proc !== spawned) return;
      this.active = false;
      this.proc = null;
      this.emit('error', err.message);
    });

    const rl = readline.createInterface({ input: spawned.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (this.proc !== spawned) return;
      const msg = line.trim();
      if (msg === 'WAKE_READY') {
        this.active = true;
        if (this.paused) {
          this.sendControl('PAUSE');
        }
        this.emit('ready');
      } else if (msg.startsWith('WAKE_HIT:')) {
        if (this.paused) return;
        const now = Date.now();
        if (now - this.lastTriggerMs < 2600) return;
        this.lastTriggerMs = now;
        const raw = msg.slice('WAKE_HIT:'.length);
        try {
          const parsed = JSON.parse(raw) as { text?: string; conf?: number };
          this.emit('wake', { phrase: parsed.text || this.phrase, confidence: Number(parsed.conf) || 0.8 });
        } catch {
          this.emit('wake', { phrase: this.phrase, confidence: 0.8 });
        }
      } else if (msg.startsWith('WAKE_ERR:')) {
        this.active = false;
        this.emit('error', msg.slice('WAKE_ERR:'.length));
      }
    });

    spawned.on('exit', () => {
      if (this.proc !== spawned) return;
      this.active = false;
      this.proc = null;
    });

    return true;
  }

  private sendControl(cmd: 'PAUSE' | 'RESUME' | 'QUIT'): void {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) return;
    try {
      this.proc.stdin.write(cmd + '\n');
    } catch {
      // ignore
    }
  }

  setPaused(paused: boolean): void {
    const next = Boolean(paused);
    if (next === this.paused) return;
    this.paused = next;
    this.sendControl(next ? 'PAUSE' : 'RESUME');
  }

  isActive(): boolean {
    return this.active;
  }

  stop(): void {
    this.active = false;
    const p = this.proc;
    this.proc = null;
    if (p && !p.killed) {
      try {
        if (p.stdin.writable) p.stdin.write('QUIT\n');
      } catch {
        // ignore
      }
      killTree(p);
    }
  }
}
