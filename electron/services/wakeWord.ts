import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import readline from 'node:readline';

/**
 * 100% Local ($0 API cost) Windows Wake-Word Listener ("Hey Handy").
 * Uses a constrained tiny .NET System.Speech grammar so CPU usage stays <1%,
 * works completely offline, and stays OFF by default until enabled in Settings.
 */
export class LocalWakeWordEngine extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private active = false;
  private paused = false;
  private lastTriggerMs = 0;
  private phrase = 'Hey Handy';

  start(customPhrase?: string, minConfidence = 0.84): boolean {
    this.stop();
    const clean = String(customPhrase || 'Hey Handy')
      .replace(/[^a-zA-Z0-9\s'-]/g, '')
      .trim()
      .slice(0, 32);
    this.phrase = clean || 'Hey Handy';
    const clampedConf = Math.max(0.55, Math.min(0.96, Number(minConfidence) || 0.80));
    // Because DictationGrammar ('noise') already absorbs non-wake TV speech, calibrate the
    // 'wake' threshold slightly lower (-0.12) so "Hey Handy" fires reliably on the 1st try!
    const confThreshold = Math.max(0.48, clampedConf - 0.12).toFixed(2);
    const dictConfThreshold = Math.max(0.40, clampedConf - 0.25).toFixed(2);
    // Keep noise-absorber weight gentle (0.10..0.38) so it catches TV chatter without starving "Hey Handy"
    const noiseWeight = Math.max(0.10, Math.min(0.38, 0.10 + ((clampedConf - 0.6) / 0.35) * 0.28)).toFixed(2);

    const variants = Array.from(
      new Set([
        this.phrase,
        'Hey Handy',
        'Hey Mister Handy',
        'Okay Handy',
        'OK Handy',
      ])
    );
    const psChoices = variants.map((v) => `'${v.replace(/'/g, "''")}'`).join(',');
    const escapedCustomRegex = this.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const wakeRegex = `(?i)\\b((hey|okay|ok)\\s+(mister\\s+|mr\\.?\\s+)?handy|${escapedCustomRegex})\\b`;

    // Give 'wake' higher Priority + Weight than the background DictationGrammar ('noise') so
    // "Hey Handy" triggers reliably, while TV / room chatter is absorbed by 'noise' and ignored.
    // Also rescue exact wake-phrase hits decoded inside 'noise' (e.g. "Hey Handy what's the weather").
    const script = `
Add-Type -AssemblyName System.Speech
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

  $rec.SetInputToDefaultAudioDevice()
  $rec.BabbleTimeout = [TimeSpan]::FromSeconds(0)
  $rec.InitialSilenceTimeout = [TimeSpan]::FromSeconds(0)
  $rec.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(350)
  $rec.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(450)

  [Console]::Out.WriteLine("WAKE_READY")
  [Console]::Out.Flush()

  while ($true) {
    $res = $rec.Recognize([TimeSpan]::FromSeconds(4))
    if ($res -ne $null -and $res.Grammar -ne $null) {
      if ($res.Grammar.Name -eq 'wake' -and $res.Confidence -ge ${confThreshold}) {
        [Console]::Out.WriteLine("WAKE_HIT:" + $res.Text + "|" + [math]::Round($res.Confidence, 2))
        [Console]::Out.Flush()
      } elseif ($res.Grammar.Name -eq 'noise' -and $res.Confidence -ge ${dictConfThreshold} -and $res.Text -match '${wakeRegex.replace(/'/g, "''")}') {
        [Console]::Out.WriteLine("WAKE_HIT:" + $res.Text + "|" + [math]::Round($res.Confidence, 2))
        [Console]::Out.Flush()
      }
    }
  }
} catch {
  [Console]::Out.WriteLine("WAKE_ERR:" + $_.Exception.Message)
  [Console]::Out.Flush()
}
`.trim();

    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const msg = line.trim();
      if (msg === 'WAKE_READY') {
        this.active = true;
        this.emit('ready');
      } else if (msg.startsWith('WAKE_HIT:')) {
        if (this.paused) return;
        const now = Date.now();
        if (now - this.lastTriggerMs < 2600) return;
        this.lastTriggerMs = now;
        const payload = msg.slice('WAKE_HIT:'.length);
        const [heard, conf] = payload.split('|');
        this.emit('wake', { phrase: heard || this.phrase, confidence: Number(conf) || 0.8 });
      } else if (msg.startsWith('WAKE_ERR:')) {
        this.active = false;
        this.emit('error', msg.slice('WAKE_ERR:'.length));
      }
    });

    this.proc.on('exit', () => {
      this.active = false;
    });

    return true;
  }

  setPaused(paused: boolean): void {
    this.paused = Boolean(paused);
  }

  isActive(): boolean {
    return this.active;
  }

  stop(): void {
    this.active = false;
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
