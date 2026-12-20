/**
 * Aura Audio Engine v1.4
 * - Unified 16kHz 16-bit LE mono PCM capture for BOTH Online (Gemini 4 Live) AND Offline (Local Qwen4 WAV STT)
 * - Supports TRUE Hold-to-Talk (PTT) AND Hands-Free Auto VAD in BOTH Online & Offline modes
 * - Synthesizes crisp start/stop audio chimes + drives 60fps FluidGlassOrb waveforms
 * - Plays back 24kHz PCM from Gemini Live + Windows SpeechSynthesis TTS for Offline Qwen4
 */
(function () {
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
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Int16Array(bytes.buffer);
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
      this.selectedDeviceId = '';
      this.onMeterLevel = null; // optional live mic tester callback in Settings

      // Mode flags
      this.pttMode = true;
      this.pttGateOpen = false;
      this.offlineMode = false; // true = buffer 16kHz PCM for local WAV STT; false = stream to Gemini Live
      this.offlineChunks = [];
      this.offlinePreRoll = []; // ~450ms ring buffer so AUTO mode never clips starting syllables!
      this.offlinePaused = false; // pause auto-VAD while Qwen is thinking/speaking
      this.speakGen = 0;

      this.vadThreshold = 0.016;
      this.isSpeakingNow = false;
      this.lastVoiceMs = 0;
      this.hangoverMs = 820;

      // 24kHz PCM playback context
      this.playCtx = null;
      this.analyser = null;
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
          void this.startMic();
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
      this.offlinePreRoll = [];
      this.isSpeakingNow = false;
      this.pttGateOpen = false;
    }

    setOfflinePaused(paused) {
      this.offlinePaused = Boolean(paused);
      if (this.offlinePaused) {
        this.offlineChunks = [];
        this.offlinePreRoll = [];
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
      }
    }

    setPttGate(open) {
      const wasOpen = this.pttGateOpen;
      this.pttGateOpen = Boolean(open);

      if (this.pttGateOpen && !wasOpen) {
        this.offlineChunks = [];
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

    flushOfflineBuffer() {
      if (!this.offlineChunks.length) {
        if (this.onOfflineAudioCaptured) this.onOfflineAudioCaptured('');
        return;
      }
      const combined = concatByteArrays(this.offlineChunks);
      this.offlineChunks = [];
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
        this.startOutputMeter();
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

    startOutputMeter() {
      const data = new Uint8Array(this.analyser.frequencyBinCount);
      const tick = () => {
        if (this.activeSources.size > 0 && this.analyser) {
          this.analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          this.onAmplitude(Math.min(1, rms * 3.8));
        } else if (this.offlineSpeaking) {
          const fake = 0.24 + Math.abs(Math.sin(performance.now() * 0.015)) * 0.44;
          this.onAmplitude(fake);
        }
        this.meterRaf = requestAnimationFrame(tick);
      };
      this.meterRaf = requestAnimationFrame(tick);
    }

    async startMic() {
      if (this.isCapturing) return;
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

      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });

      this.captureCtx = new AudioContext();
      const source = this.captureCtx.createMediaStreamSource(this.micStream);
      this.processor = this.captureCtx.createScriptProcessor(4096, 1, 1);

      this.processor.onaudioprocess = (ev) => {
        if (!this.isCapturing) return;
        const input = ev.inputBuffer.getChannelData(0);

        let sum = 0;
        for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / input.length);
        if (this.onMeterLevel) {
          this.onMeterLevel(Math.min(1, rms * 5.8));
        }

        // Push-to-Talk mode (works identically for Online Gemini Live AND Offline Local Qwen4!)
        if (this.pttMode) {
          if (!this.pttGateOpen) return;
          if (this.activeSources.size === 0 && !this.offlineSpeaking) {
            this.onAmplitude(Math.min(1, rms * 5.4));
          }
          const down = downsampleFloat32(input, this.captureCtx.sampleRate, 16000);
          const pcmBytes = floatTo16BitPCM(down);
          if (this.offlineMode) {
            this.offlineChunks.push(pcmBytes);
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
        const down = downsampleFloat32(input, this.captureCtx.sampleRate, 16000);
        const pcmBytes = floatTo16BitPCM(down);

        if (rms >= this.vadThreshold) {
          if (!this.isSpeakingNow && this.offlineMode && this.offlinePreRoll.length) {
            // Prepend ~450ms of pre-roll audio so opening consonants ("Can...", "Play...") are never clipped!
            this.offlineChunks.push(...this.offlinePreRoll);
            this.offlinePreRoll = [];
          }
          this.isSpeakingNow = true;
          this.lastVoiceMs = now;
        }

        if (this.isSpeakingNow) {
          if (this.offlineMode) {
            this.offlineChunks.push(pcmBytes);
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
        } else if (this.offlineMode) {
          this.offlinePreRoll.push(pcmBytes);
          if (this.offlinePreRoll.length > 6) {
            this.offlinePreRoll.shift();
          }
        }
      };

      source.connect(this.processor);
      this.processor.connect(this.captureCtx.destination);
      this.isCapturing = true;
    }

    stopMic() {
      this.isCapturing = false;
      this.isSpeakingNow = false;
      this.pttGateOpen = false;
      this.offlineChunks = [];
      if (this.processor) {
        this.processor.disconnect();
        this.processor = null;
      }
      if (this.captureCtx) {
        void this.captureCtx.close();
        this.captureCtx = null;
      }
      if (this.micStream) {
        for (const t of this.micStream.getTracks()) t.stop();
        this.micStream = null;
      }
      this.onAmplitude(0);
    }

    playPcm24k(base64Pcm) {
      this.ensurePlaybackCtx();
      const int16 = base64ToInt16(base64Pcm);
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

    interrupt() {
      this.speakGen += 1;
      if (this.playbackEndTimer) {
        clearTimeout(this.playbackEndTimer);
        this.playbackEndTimer = null;
      }
      for (const src of this.activeSources) {
        try {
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
        window.speechSynthesis.cancel();
      }
      this.offlineSpeaking = false;
      this.onAmplitude(0);
    }

    async playEncodedAudio(base64Audio, onDone) {
      const gen = this.speakGen;
      try {
        this.ensurePlaybackCtx();
        const bin = atob(base64Audio);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const audioBuffer = await this.playCtx.decodeAudioData(bytes.buffer.slice(0));
        if (gen !== this.speakGen) return false;

        const src = this.playCtx.createBufferSource();
        src.buffer = audioBuffer;
        src.connect(this.analyser);

        this.activeSources.add(src);
        this.offlineSpeaking = true;
        src.onended = () => {
          this.activeSources.delete(src);
          if (this.activeSources.size === 0) {
            this.offlineSpeaking = false;
            if (!this.isCapturing) this.onAmplitude(0);
            if (onDone) onDone();
            if (this.onPlaybackEnded) this.onPlaybackEnded();
          }
        };
        src.start();
        return true;
      } catch {
        return false;
      }
    }

    speakOffline(text, preferredVoiceName, onDone) {
      this.interrupt();
      const myGen = this.speakGen;
      const clean = String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/[*_`#]/g, '')
        .trim();
      if (!clean) {
        if (onDone) onDone();
        return;
      }

      // Use $0 Microsoft Edge British Neural TTS (en-GB-RyanNeural by default) unless user explicitly picked a local Windows SAPI voice!
      const wantsNeural = !preferredVoiceName || /Neural$/i.test(preferredVoiceName);
      if (wantsNeural && window.aura && typeof window.aura.synthesizeNeuralTts === 'function') {
        this.offlineSpeaking = true;
        void window.aura
          .synthesizeNeuralTts({
            text: clean,
            voice: preferredVoiceName || 'en-GB-RyanNeural',
          })
          .then(async (res) => {
            if (myGen !== this.speakGen) return;
            if (res && res.ok && res.audioBase64) {
              const played = await this.playEncodedAudio(res.audioBase64, onDone);
              if (played) return;
            }
            if (myGen === this.speakGen) {
              this.speakSapiFallback(clean, preferredVoiceName, onDone);
            }
          })
          .catch(() => {
            if (myGen === this.speakGen) {
              this.speakSapiFallback(clean, preferredVoiceName, onDone);
            }
          });
        return;
      }

      this.speakSapiFallback(clean, preferredVoiceName, onDone);
    }

    speakSapiFallback(clean, preferredVoiceName, onDone) {
      if (!('speechSynthesis' in window)) {
        this.offlineSpeaking = false;
        if (onDone) onDone();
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
      utter.onstart = () => {
        this.offlineSpeaking = true;
      };
      utter.onend = () => {
        this.offlineSpeaking = false;
        this.onAmplitude(0);
        if (onDone) onDone();
        if (this.onPlaybackEnded) this.onPlaybackEnded();
      };
      utter.onerror = () => {
        this.offlineSpeaking = false;
        this.onAmplitude(0);
        if (onDone) onDone();
      };
      window.speechSynthesis.speak(utter);
    }
  }

  window.AuraAudioEngine = AuraAudioEngine;
})();
