/**
 * Aura Audio Engine v2.0
 * - Unified 16kHz 16-bit LE mono PCM capture for Online (Gemini Live), Offline (Local Qwen/Whisper), & External modes
 * - Supports TRUE Hold-to-Talk (PTT) AND Hands-Free Auto VAD with ~450ms pre-roll in BOTH Online & Offline modes
 * - Sentence-chunked streaming neural TTS (Edge Neural / 100% Offline Piper British Neural / SAPI fallback) with look-ahead prefetch
 * - On-demand rAF output metering (zero idle CPU/GPU wakeups when silent)
 * - Clean interrupt/barge-in handling without ever stranding AUTO-mode callbacks
 */
(function () {
  const MAX_OFFLINE_PCM_BYTES = 16000 * 2 * 60; // 60s hard ceiling (~1.92 MB)

  function floatTo16BitPCM(float32Array) {
    const buffer = new ArrayBuffer(float32Array.length * 2);
    const view = new DataView(buffer);
    for (let i = 0; i < float32Array.length; i++) {
      const s = Math.max(-1, Math.min(1, float32Array[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Uint8Array(buffer);
  }

  function downsampleFloat32(input, inputRate, targetRate) {
    if (inputRate === targetRate) return input;
    const ratio = inputRate / targetRate;
    const outLength = Math.floor(input.length / ratio);
    const result = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      result[i] = sum / Math.max(1, end - start);
    }
    return result;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function concatByteArrays(arrays) {
    let total = 0;
    for (const a of arrays) total += a.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    return out;
  }

  function base64ToInt16(base64) {
    if (!base64) return new Int16Array(0);
    const binary = atob(base64);
    const len = binary.length - (binary.length % 2);
    if (len <= 0) return new Int16Array(0);
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Int16Array(bytes.buffer);
  }

  function cleanTextForSpeech(text, maxChars = 420) {
    const raw = String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\((?:spotify|https?|file|mailto):[^)\s]+\)/gi, '')
      .replace(/\b(?:spotify|https?|file|mailto):\S+/gi, '')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      .replace(/\r\n/g, '\n')
      .trim();
    if (!raw) return '';

    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    const isListOrTable = (l) => /^([-*•]|\d+[.)])\s+/.test(l) || /^\|.+\|$/.test(l);
    const listCount = lines.filter(isListOrTable).length;

    let candidate;
    if (listCount >= 3) {
      const prose = lines
        .filter((l) => !isListOrTable(l) && !/^#{1,6}\s+/.test(l) && !/^---+$/.test(l))
        .map((l) => l.replace(/[*_`#>|]/g, '').replace(/:$/, '.').trim())
        .filter((l) => l.length > 2);
      const intro = prose[0] || '';
      const outro = prose.length > 1 ? prose[prose.length - 1] : '';
      const combined = [intro, outro]
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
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

  /**
   * Splits longer text into natural sentence chunks (<= 220 chars) so TTS starts speaking
   * the first sentence immediately while prefetching the next sentence in parallel.
   */
  function splitSpeechChunks(clean) {
    if (clean.length <= 180) return [clean];
    const sentences = clean.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [clean];
    const chunks = [];
    let current = '';
    for (const raw of sentences) {
      const s = raw.trim();
      if (!s) continue;
      if (!current) {
        current = s;
      } else if (current.length + 1 + s.length <= 220) {
        current += ' ' + s;
      } else {
        chunks.push(current);
        current = s;
      }
    }
    if (current) chunks.push(current);
    // Cap total spoken chunks to avoid reading walls of text forever (~1000 chars)
    return chunks.slice(0, 6);
  }

  class AuraAudioEngine {
    constructor({ onAudioChunk, onSpeechEnd, onOfflineAudioCaptured, onAmplitude, onPlaybackEnded }) {
      this.onAudioChunk = onAudioChunk;
      this.onSpeechEnd = onSpeechEnd;
      this.onOfflineAudioCaptured = onOfflineAudioCaptured;
      this.onAmplitude = onAmplitude;
      this.onPlaybackEnded = onPlaybackEnded || null;
      this.playbackEndTimer = null;

      this.micStream = null;
      this.captureCtx = null;
      this.processor = null;
      this.isCapturing = false;
      this.micStartToken = 0;
      this.selectedDeviceId = '';
      this.onMeterLevel = null; // optional live mic tester callback in Settings

      // Mode flags
      this.pttMode = true;
      this.pttGateOpen = false;
      this.offlineMode = false; // true = buffer 16kHz PCM for local STT; false = stream to Gemini Live
      this.offlineChunks = [];
      this.offlineBytes = 0;
      this.preRoll = []; // ~450ms ring buffer so AUTO mode never clips starting syllables (Online & Offline)
      this.offlinePaused = false; // pause auto-VAD while AI is thinking/speaking
      this.speakGen = 0;
      this.activeSpeakDone = null;
      this.sapiWatchdog = null;

      this.vadThreshold = 0.016;
      this.isSpeakingNow = false;
      this.lastVoiceMs = 0;
      this.hangoverMs = 820;

      // 24kHz PCM playback context
      this.playCtx = null;
      this.analyser = null;
      this.analyserBuf = null;
      this.nextPlayTime = 0;
      this.activeSources = new Set();
      this.meterRaf = null;
      this.offlineSpeaking = false;
    }

    setVadThreshold(val) {
      if (typeof val === 'number' && val > 0.002) {
        this.vadThreshold = val;
      }
    }

    setHangoverMs(ms) {
      if (typeof ms === 'number' && ms >= 400) {
        this.hangoverMs = ms;
      }
    }

    setDeviceId(deviceId) {
      const next = String(deviceId || '');
      if (next !== this.selectedDeviceId) {
        this.selectedDeviceId = next;
        if (this.isCapturing) {
          this.stopMic();
          this.startMic().catch(() => {});
        }
      }
    }

    setMeterCallback(cb) {
      this.onMeterLevel = typeof cb === 'function' ? cb : null;
    }

    isSpeakingOutput() {
      return this.activeSources.size > 0 || this.offlineSpeaking;
    }

    setOfflineMode(isOffline) {
      const next = Boolean(isOffline);
      if (next === this.offlineMode) return;
      this.offlineMode = next;
      this.offlineChunks = [];
      this.offlineBytes = 0;
      this.preRoll = [];
      this.isSpeakingNow = false;
      this.pttGateOpen = false;
    }

    setOfflinePaused(paused) {
      this.offlinePaused = Boolean(paused);
      if (this.offlinePaused) {
        this.offlineChunks = [];
        this.offlineBytes = 0;
        this.preRoll = [];
        this.isSpeakingNow = false;
      }
    }

    setPttMode(isPtt) {
      const next = Boolean(isPtt);
      if (next === this.pttMode) return;
      this.pttMode = next;
      if (this.pttMode) {
        this.pttGateOpen = false;
        this.isSpeakingNow = false;
        this.offlineChunks = [];
        this.offlineBytes = 0;
        this.preRoll = [];
      }
    }

    setPttGate(open) {
      const wasOpen = this.pttGateOpen;
      this.pttGateOpen = Boolean(open);

      if (this.pttGateOpen && !wasOpen) {
        this.offlineChunks = [];
        this.offlineBytes = 0;
      }

      if (wasOpen && !this.pttGateOpen) {
        this.onAmplitude(0);
        if (this.offlineMode) {
          this.flushOfflineBuffer();
        } else {
          this.onSpeechEnd();
        }
      }
    }

    pushOfflineChunk(pcmBytes) {
      if (this.offlineBytes + pcmBytes.length > MAX_OFFLINE_PCM_BYTES) return;
      this.offlineChunks.push(pcmBytes);
      this.offlineBytes += pcmBytes.length;
    }

    flushOfflineBuffer() {
      if (!this.offlineChunks.length) {
        if (this.onOfflineAudioCaptured) this.onOfflineAudioCaptured('');
        return;
      }
      const combined = concatByteArrays(this.offlineChunks);
      this.offlineChunks = [];
      this.offlineBytes = 0;
      if (this.onOfflineAudioCaptured) {
        this.onOfflineAudioCaptured(bytesToBase64(combined));
      }
    }

    ensurePlaybackCtx() {
      if (!this.playCtx) {
        this.playCtx = new AudioContext({ sampleRate: 24000 });
        this.analyser = this.playCtx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.connect(this.playCtx.destination);
        this.analyserBuf = new Uint8Array(this.analyser.frequencyBinCount);
      }
      if (this.playCtx.state === 'suspended') {
        void this.playCtx.resume();
      }
    }

    playCue(kind) {
      try {
        this.ensurePlaybackCtx();
        const now = this.playCtx.currentTime;
        const osc = this.playCtx.createOscillator();
        const gain = this.playCtx.createGain();
        osc.type = 'sine';
        if (kind === 'start') {
          osc.frequency.setValueAtTime(520, now);
          osc.frequency.exponentialRampToValueAtTime(760, now + 0.08);
        } else {
          osc.frequency.setValueAtTime(580, now);
          osc.frequency.exponentialRampToValueAtTime(380, now + 0.08);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.09, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        osc.connect(gain);
        gain.connect(this.playCtx.destination);
        osc.start(now);
        osc.stop(now + 0.11);
      } catch {
        // ignore
      }
    }

    ensureOutputMeter() {
      if (this.meterRaf !== null) return;
      const tick = () => {
        if (this.activeSources.size > 0 && this.analyser && this.analyserBuf) {
          this.analyser.getByteTimeDomainData(this.analyserBuf);
          let sum = 0;
          for (let i = 0; i < this.analyserBuf.length; i++) {
            const v = (this.analyserBuf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / this.analyserBuf.length);
          this.onAmplitude(Math.min(1, rms * 3.8));
          this.meterRaf = requestAnimationFrame(tick);
        } else if (this.offlineSpeaking) {
          const fake = 0.24 + Math.abs(Math.sin(performance.now() * 0.015)) * 0.44;
          this.onAmplitude(fake);
          this.meterRaf = requestAnimationFrame(tick);
        } else {
          this.meterRaf = null;
          if (!this.isCapturing) this.onAmplitude(0);
        }
      };
      this.meterRaf = requestAnimationFrame(tick);
    }

    stopOutputMeter() {
      if (this.meterRaf !== null) {
        cancelAnimationFrame(this.meterRaf);
        this.meterRaf = null;
      }
    }

    async startMic() {
      if (this.isCapturing) return;
      const myToken = ++this.micStartToken;
      this.ensurePlaybackCtx();

      const audioConstraints = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (this.selectedDeviceId) {
        audioConstraints.deviceId = { ideal: this.selectedDeviceId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });

      // If stopMic() or a newer startMic() ran while waiting on getUserMedia, tear down immediately.
      if (myToken !== this.micStartToken) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      this.micStream = stream;
      this.captureCtx = new AudioContext();
      const source = this.captureCtx.createMediaStreamSource(this.micStream);
      this.processor = this.captureCtx.createScriptProcessor(4096, 1, 1);

      this.processor.onaudioprocess = (ev) => {
        if (!this.isCapturing || !this.captureCtx) return;
        const input = ev.inputBuffer.getChannelData(0);

        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / input.length);
        if (this.onMeterLevel) {
          this.onMeterLevel(Math.min(1, rms * 5.8));
        }

        // Push-to-Talk mode (works identically for Online, Offline, & External!)
        if (this.pttMode) {
          if (!this.pttGateOpen) return;
          if (this.activeSources.size === 0 && !this.offlineSpeaking) {
            this.onAmplitude(Math.min(1, rms * 5.4));
          }
          const down = downsampleFloat32(input, this.captureCtx.sampleRate, 16000);
          const pcmBytes = floatTo16BitPCM(down);
          if (this.offlineMode) {
            this.pushOfflineChunk(pcmBytes);
          } else {
            this.onAudioChunk(bytesToBase64(pcmBytes));
          }
          return;
        }

        // Hands-Free AUTO VAD mode
        if (this.offlineMode && (this.offlinePaused || this.offlineSpeaking)) {
          return;
        }

        if (this.activeSources.size === 0 && !this.offlineSpeaking) {
          this.onAmplitude(Math.min(1, rms * 5.2));
        }

        const now = performance.now();
        const isLoud = rms >= this.vadThreshold;

        // Avoid downsampling when silent in Online mode unless keeping the small 5-frame preRoll
        const down = downsampleFloat32(input, this.captureCtx.sampleRate, 16000);
        const pcmBytes = floatTo16BitPCM(down);

        if (isLoud) {
          if (!this.isSpeakingNow && this.preRoll.length) {
            if (this.offlineMode) {
              for (const chunk of this.preRoll) this.pushOfflineChunk(chunk);
            } else {
              for (const chunk of this.preRoll) this.onAudioChunk(bytesToBase64(chunk));
            }
            this.preRoll = [];
          }
          this.isSpeakingNow = true;
          this.lastVoiceMs = now;
        }

        if (this.isSpeakingNow) {
          if (this.offlineMode) {
            this.pushOfflineChunk(pcmBytes);
          } else {
            this.onAudioChunk(bytesToBase64(pcmBytes));
          }

          if (now - this.lastVoiceMs > this.hangoverMs) {
            this.isSpeakingNow = false;
            if (this.offlineMode) {
              this.flushOfflineBuffer();
            } else {
              this.onSpeechEnd();
            }
          }
        } else {
          this.preRoll.push(pcmBytes);
          if (this.preRoll.length > 5) {
            this.preRoll.shift();
          }
        }
      };

      source.connect(this.processor);
      this.processor.connect(this.captureCtx.destination);
      this.isCapturing = true;
    }

    stopMic() {
      this.micStartToken += 1;
      this.isCapturing = false;
      this.isSpeakingNow = false;
      this.pttGateOpen = false;
      this.offlineChunks = [];
      this.offlineBytes = 0;
      this.preRoll = [];
      if (this.processor) {
        try {
          this.processor.onaudioprocess = null;
          this.processor.disconnect();
        } catch {
          // ignore
        }
        this.processor = null;
      }
      if (this.captureCtx) {
        void this.captureCtx.close().catch(() => {});
        this.captureCtx = null;
      }
      if (this.micStream) {
        for (const t of this.micStream.getTracks()) t.stop();
        this.micStream = null;
      }
      this.onAmplitude(0);
    }

    playPcm24k(base64Pcm) {
      const int16 = base64ToInt16(base64Pcm);
      if (!int16.length) return;
      this.ensurePlaybackCtx();

      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768;
      }

      const audioBuffer = this.playCtx.createBuffer(1, float32.length, 24000);
      audioBuffer.copyToChannel(float32, 0);

      const src = this.playCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(this.analyser);

      const now = this.playCtx.currentTime;
      const startAt = Math.max(now + 0.015, this.nextPlayTime);
      this.nextPlayTime = startAt + audioBuffer.duration;

      this.activeSources.add(src);
      this.ensureOutputMeter();
      if (this.playbackEndTimer) {
        clearTimeout(this.playbackEndTimer);
        this.playbackEndTimer = null;
      }
      src.onended = () => {
        this.activeSources.delete(src);
        if (this.activeSources.size === 0) {
          if (!this.isCapturing) this.onAmplitude(0);
          if (this.onPlaybackEnded) {
            clearTimeout(this.playbackEndTimer);
            this.playbackEndTimer = setTimeout(() => {
              if (this.activeSources.size === 0 && !this.offlineSpeaking) {
                this.onPlaybackEnded();
              }
            }, 240);
          }
        }
      };
      src.start(startAt);
    }

    finishActiveSpeakCallback() {
      const done = this.activeSpeakDone;
      this.activeSpeakDone = null;
      if (this.sapiWatchdog) {
        clearTimeout(this.sapiWatchdog);
        this.sapiWatchdog = null;
      }
      if (typeof done === 'function') {
        try {
          done();
        } catch {
          // ignore
        }
      }
    }

    interrupt() {
      this.speakGen += 1;
      if (this.playbackEndTimer) {
        clearTimeout(this.playbackEndTimer);
        this.playbackEndTimer = null;
      }
      for (const src of this.activeSources) {
        try {
          src.onended = null;
          src.stop();
        } catch {
          // ignore
        }
      }
      this.activeSources.clear();
      if (this.playCtx) {
        this.nextPlayTime = this.playCtx.currentTime;
      }
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      this.offlineSpeaking = false;
      this.stopOutputMeter();
      this.onAmplitude(0);
      // Invoke any pending speakOffline completion callback so AUTO-mode VAD never freezes!
      this.finishActiveSpeakCallback();
    }

    playEncodedAudioAsync(base64Audio, gen) {
      return new Promise(async (resolve) => {
        try {
          this.ensurePlaybackCtx();
          if (this.playCtx.state === 'suspended') {
            await this.playCtx.resume().catch(() => {});
          }
          if (gen !== this.speakGen) return resolve(false);

          const bin = atob(base64Audio);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const audioBuffer = await this.playCtx.decodeAudioData(bytes.buffer.slice(0));
          if (gen !== this.speakGen) return resolve(false);

          const src = this.playCtx.createBufferSource();
          src.buffer = audioBuffer;
          src.connect(this.analyser);

          this.activeSources.add(src);
          this.offlineSpeaking = true;
          this.ensureOutputMeter();
          src.onended = () => {
            this.activeSources.delete(src);
            resolve(gen === this.speakGen);
          };
          src.start();
        } catch {
          resolve(false);
        }
      });
    }

    speakOffline(text, preferredVoiceName, onDone, engine = 'auto') {
      this.interrupt();
      const myGen = this.speakGen;
      const clean = cleanTextForSpeech(text);
      if (!clean) {
        if (onDone) onDone();
        return;
      }

      this.activeSpeakDone = typeof onDone === 'function' ? onDone : null;

      // Explicit Windows SAPI mode or user picked a local SAPI voice name
      const engineMode = String(engine || 'auto');
      const wantsSapiOnly =
        engineMode === 'sapi' ||
        (engineMode !== 'piper' && preferredVoiceName && !/Neural$/i.test(preferredVoiceName));

      if (!wantsSapiOnly && window.aura && typeof window.aura.synthesizeNeuralTts === 'function') {
        const chunks = splitSpeechChunks(clean);
        this.offlineSpeaking = true;
        this.ensureOutputMeter();

        const synth = (chunkText) =>
          window.aura
            .synthesizeNeuralTts({
              text: chunkText,
              voice: preferredVoiceName || 'en-GB-RyanNeural',
              engine: engineMode,
            })
            .catch(() => ({ ok: false }));

        (async () => {
          let nextPromise = synth(chunks[0]);
          for (let i = 0; i < chunks.length; i++) {
            if (myGen !== this.speakGen) return;
            const res = await nextPromise;
            if (myGen !== this.speakGen) return;
            // Prefetch next sentence immediately while current sentence decodes & plays!
            if (i + 1 < chunks.length) {
              nextPromise = synth(chunks[i + 1]);
            }
            if (res && res.ok && res.audioBase64) {
              const ok = await this.playEncodedAudioAsync(res.audioBase64, myGen);
              if (myGen !== this.speakGen) return;
              if (!ok) {
                const remaining = chunks.slice(i).join(' ');
                this.speakSapiFallback(remaining, preferredVoiceName, myGen);
                return;
              }
            } else {
              const remaining = chunks.slice(i).join(' ');
              this.speakSapiFallback(remaining, preferredVoiceName, myGen);
              return;
            }
          }

          if (myGen === this.speakGen) {
            this.offlineSpeaking = false;
            if (!this.isCapturing) this.onAmplitude(0);
            this.finishActiveSpeakCallback();
            if (this.onPlaybackEnded) this.onPlaybackEnded();
          }
        })();
        return;
      }

      this.speakSapiFallback(clean, preferredVoiceName, myGen);
    }

    speakSapiFallback(clean, preferredVoiceName, myGen) {
      if (myGen !== this.speakGen) return;
      if (!('speechSynthesis' in window)) {
        this.offlineSpeaking = false;
        this.finishActiveSpeakCallback();
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      const voices = window.speechSynthesis.getVoices();
      if (preferredVoiceName && !/Neural$/i.test(preferredVoiceName)) {
        const match = voices.find((v) => v.name === preferredVoiceName);
        if (match) utter.voice = match;
      } else {
        const natural =
          voices.find((v) => /en-GB/i.test(v.lang) && /george|ryan|natural|hazel/i.test(v.name)) ||
          voices.find((v) => /natural|aria|jenny|mark|david/i.test(v.name) && /en/i.test(v.lang));
        if (natural) utter.voice = natural;
      }
      utter.rate = 1.04;

      const conclude = () => {
        if (myGen !== this.speakGen) return;
        this.offlineSpeaking = false;
        this.onAmplitude(0);
        this.finishActiveSpeakCallback();
        if (this.onPlaybackEnded) this.onPlaybackEnded();
      };

      utter.onstart = () => {
        if (myGen !== this.speakGen) return;
        this.offlineSpeaking = true;
        this.ensureOutputMeter();
      };
      utter.onend = conclude;
      utter.onerror = conclude;

      // Safety watchdog in case Chromium speechSynthesis silently drops onend
      if (this.sapiWatchdog) clearTimeout(this.sapiWatchdog);
      this.sapiWatchdog = setTimeout(conclude, Math.max(12000, Math.min(90000, clean.length * 145)));

      this.offlineSpeaking = true;
      this.ensureOutputMeter();
      window.speechSynthesis.speak(utter);
    }
  }

  window.AuraAudioEngine = AuraAudioEngine;
})();
