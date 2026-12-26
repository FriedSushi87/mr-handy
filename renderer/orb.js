/**
 * Mr. Handy Animated Floating Robot & Fluid Glass Orb Renderer (deltaTime-normalized HTML5 Canvas)
 * - Activity animations (supported on BOTH Mr. Handy & Fluid Glass Orb):
 *     thinking  -> orbiting violet/gold thought orbs + rotating gear ring
 *     searching -> sweeping translucent cyan radar cone / ring
 *     painting  -> swirling rainbow/golden prism sparkles
 *     acting    -> energetic gesturing arms / warm amber orbital ring
 * - Performance optimizations:
 *     - deltaTime normalized (120Hz/144Hz/240Hz monitors run at the exact same speed as 60Hz)
 *     - pause() / resume() support when hidden or viewing Settings/Popups
 *     - 30fps calm-idle throttle & cached static chrome gradients
 * - 3 Fun Interactive Butler Emotes (`triggerFunEmote()`):
 *     0: Joyful 360° barrel-roll spin + thruster sparkle burst
 *     1: Polite British gentleman bow + arm flourish + friendly center-eye wink
 *     2: Excited plasma hover-hop + brisk happy pincer wave + star glints
 */
(function () {
  const THEME_IDLE = {
    nebula: { c1: [86, 178, 255], c2: [128, 92, 255], c3: [64, 224, 245], glow: [96, 158, 255] },
    emerald: { c1: [40, 226, 168], c2: [24, 154, 198], c3: [120, 255, 214], glow: [48, 220, 175] },
    solar: { c1: [255, 178, 72], c2: [255, 96, 128], c3: [255, 224, 130], glow: [255, 160, 88] },
    crimson: { c1: [255, 90, 154], c2: [168, 56, 228], c3: [255, 166, 204], glow: [244, 96, 168] },
    slate: { c1: [168, 192, 226], c2: [104, 124, 164], c3: [224, 236, 255], glow: [158, 184, 222] },
  };

  const PALETTES = {
    idle: { c1: [168, 192, 226], c2: [104, 124, 164], c3: [224, 236, 255], glow: [158, 184, 222] },
    connecting: { c1: [120, 195, 255], c2: [150, 120, 255], c3: [180, 235, 255], glow: [130, 190, 255] },
    listening: { c1: [42, 250, 176], c2: [38, 195, 255], c3: [138, 255, 220], glow: [48, 245, 190] },
    thinking: { c1: [176, 108, 255], c2: [255, 118, 208], c3: [215, 180, 255], glow: [186, 112, 255] },
    searching: { c1: [38, 228, 255], c2: [52, 132, 255], c3: [170, 252, 255], glow: [56, 225, 255] },
    painting: { c1: [255, 196, 78], c2: [232, 102, 255], c3: [255, 238, 150], glow: [255, 178, 110] },
    speaking: { c1: [72, 186, 255], c2: [212, 108, 255], c3: [102, 244, 255], glow: [120, 170, 255] },
    looking: { c1: [45, 245, 255], c2: [52, 145, 255], c3: [210, 255, 255], glow: [60, 240, 255] },
    acting: { c1: [255, 184, 72], c2: [255, 102, 128], c3: [255, 232, 138], glow: [255, 164, 82] },
    offline: { c1: [52, 218, 178], c2: [32, 142, 168], c3: [130, 255, 218], glow: [56, 210, 176] },
    error: { c1: [255, 92, 122], c2: [204, 52, 92], c3: [255, 168, 150], glow: [255, 86, 116] },
  };

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpColor(cur, target, t) {
    cur[0] = lerp(cur[0], target[0], t);
    cur[1] = lerp(cur[1], target[1], t);
    cur[2] = lerp(cur[2], target[2], t);
  }

  function rgba(c, a) {
    return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;
  }

  class FluidGlassOrb {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.state = 'idle';
      this.style = 'mr-handy';
      this.targetAudio = 0;
      this.smoothAudio = 0;
      this.time = 0;
      this.emote = null; // { kind: 'spin'|'bow'|'wave', startMs, durationMs }
      this.lastEmoteIdx = -1;
      this.workerSprites = [];
      // Alive eye-tracking, natural blinking, spring drag tilt, idle habits & plasma sparks
      this.lookTargetX = 0;
      this.lookTargetY = 0;
      this.lookX = 0;
      this.lookY = 0;
      this.dragTiltTarget = 0;
      this.dragTilt = 0;
      this.dragBoost = 0;
      this.blinkTimers = [2600, 4100, 5300]; // staggered next blink timestamps (ms)
      this.blinkStarts = [0, 0, 0];
      this.nextIdleHabitAt = performance.now() + 26000;
      this.idleHabit = null; // { kind: 'glance'|'polish'|'hiccup', startMs, durationMs }
      this.sparks = Array.from({ length: 6 }, (_, i) => ({
        x: (i - 2.5) * 4,
        y: 56 + i * 8,
        vy: 0.7 + (i % 3) * 0.35,
        life: i / 6,
      }));
      this.cur = {
        c1: [...PALETTES.idle.c1],
        c2: [...PALETTES.idle.c2],
        c3: [...PALETTES.idle.c3],
        glow: [...PALETTES.idle.glow],
      };
      this.rafId = null;
      this.paused = false;
      this.lastTs = 0;
      this.lastIdleDrawTs = 0;

      // Cached static metallic body gradient (constant in robot local space)
      this.cachedBodyGrad = this.ctx.createRadialGradient(-16, -18, 6, 0, 2, 45 * 1.15);
      this.cachedBodyGrad.addColorStop(0, '#f5fbff');
      this.cachedBodyGrad.addColorStop(0.35, '#c6d6e4');
      this.cachedBodyGrad.addColorStop(0.75, '#728599');
      this.cachedBodyGrad.addColorStop(1, '#394859');

      this.start();
    }

    setState(state) {
      this.state = PALETTES[state] ? state : 'idle';
    }

    setStyle(style) {
      this.style = style === 'glass-orb' ? 'glass-orb' : 'mr-handy';
    }

    setTheme(themeName) {
      const t = THEME_IDLE[themeName] || THEME_IDLE.slate;
      PALETTES.idle = { c1: [...t.c1], c2: [...t.c2], c3: [...t.c3], glow: [...t.glow] };
    }

    setAudioLevel(level) {
      this.targetAudio = Math.max(0, Math.min(1, Number(level) || 0));
    }

    setLookTarget(nx, ny) {
      this.lookTargetX = Math.max(-1, Math.min(1, Number(nx) || 0));
      this.lookTargetY = Math.max(-1, Math.min(1, Number(ny) || 0));
    }

    setDragVelocity(vx, vy) {
      const clampedVx = Math.max(-28, Math.min(28, Number(vx) || 0));
      const clampedVy = Math.max(-28, Math.min(28, Number(vy) || 0));
      this.dragTiltTarget = Math.max(-0.28, Math.min(0.28, clampedVx * 0.015));
      const mag = Math.hypot(clampedVx, clampedVy);
      if (mag > 1) this.dragBoost = Math.min(1, mag / 16);
    }

    /**
     * Sets active background worker drones to orbit Mr. Handy on screen (up to 4 sprites).
     */
    setWorkerSprites(workers) {
      this.workerSprites = Array.isArray(workers) ? workers.slice(0, 4) : [];
    }

    pause() {
      this.paused = true;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    resume() {
      if (!this.paused && this.rafId !== null) return;
      this.paused = false;
      this.lastTs = performance.now();
      this.start();
    }

    renderWorkerSprites() {
      const list = this.workerSprites;
      if (!list || !list.length) return;
      const ctx = this.ctx;
      const cx = this.canvas.width / 2;
      const cy = this.canvas.height / 2;
      const orbitRx = this.canvas.width * 0.41;
      const orbitRy = this.canvas.height * 0.36;

      list.forEach((w, idx) => {
        const angle = this.time * 1.15 + (idx * Math.PI * 2) / list.length;
        const x = cx + Math.cos(angle) * orbitRx;
        const y = cy + Math.sin(angle) * orbitRy * 0.85 - 4;
        const isRunning = w.status === 'running';
        const isBuilder = w.kind === 'builder';

        const color = isRunning
          ? isBuilder
            ? [192, 132, 252]
            : [56, 189, 248]
          : [251, 191, 36];

        const glow = ctx.createRadialGradient(x, y, 2, x, y, 16);
        glow.addColorStop(0, rgba(color, isRunning ? 0.65 : 0.35));
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.fill();

        if (isRunning) {
          const flame = 5 + Math.sin(this.time * 14 + idx) * 2.5;
          ctx.fillStyle = rgba(color, 0.85);
          ctx.beginPath();
          ctx.moveTo(x - 3, y + 6);
          ctx.lineTo(x + 3, y + 6);
          ctx.lineTo(x, y + 6 + flame);
          ctx.closePath();
          ctx.fill();
        }

        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rgba(color, 0.95);
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = rgba(color, 1);
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * 2, y - 1, 2.3, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    triggerFunEmote() {
      const kinds = ['spin', 'bow', 'wave'];
      let idx = Math.floor(Math.random() * kinds.length);
      if (idx === this.lastEmoteIdx) idx = (idx + 1) % kinds.length;
      this.lastEmoteIdx = idx;
      this.emote = {
        kind: kinds[idx],
        startMs: performance.now(),
        durationMs: 1100,
      };
      return kinds[idx];
    }

    getEmoteProgress() {
      if (!this.emote) return null;
      const t = (performance.now() - this.emote.startMs) / this.emote.durationMs;
      if (t >= 1) {
        this.emote = null;
        return null;
      }
      return { kind: this.emote.kind, t };
    }

    start() {
      if (this.rafId !== null) return;
      this.lastTs = performance.now();
      const tick = (now) => {
        if (this.paused) {
          this.rafId = null;
          return;
        }
        const isCalmIdle =
          (this.state === 'idle' || this.state === 'offline') &&
          this.smoothAudio < 0.02 &&
          this.targetAudio < 0.02 &&
          !this.emote &&
          !this.idleHabit &&
          Math.abs(this.dragTilt) < 0.008 &&
          this.dragBoost < 0.02 &&
          (!this.workerSprites || this.workerSprites.length === 0);

        // Throttle calm idle to ~30fps to reduce desktop GPU usage
        if (!isCalmIdle || now - this.lastIdleDrawTs >= 32) {
          const dtFrames = Math.min(3.0, Math.max(0.2, ((now - this.lastTs) / 1000) * 60));
          this.lastTs = now;
          this.lastIdleDrawTs = now;
          this.render(dtFrames);
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    render(dtFrames = 1) {
      const palette = PALETTES[this.state] || PALETTES.idle;
      const colorStep = Math.min(1, 0.08 * dtFrames);
      lerpColor(this.cur.c1, palette.c1, colorStep);
      lerpColor(this.cur.c2, palette.c2, colorStep);
      lerpColor(this.cur.c3, palette.c3, colorStep);
      lerpColor(this.cur.glow, palette.glow, colorStep);

      const rate = Math.min(1, (this.targetAudio > this.smoothAudio ? 0.34 : 0.14) * dtFrames);
      this.smoothAudio = lerp(this.smoothAudio, this.targetAudio, rate);

      // Smooth cursor eye-tracking & spring drag-tilt recovery
      const lookStep = Math.min(1, 0.16 * dtFrames);
      this.lookX = lerp(this.lookX, this.lookTargetX, lookStep);
      this.lookY = lerp(this.lookY, this.lookTargetY, lookStep);
      this.dragTilt = lerp(this.dragTilt, this.dragTiltTarget, Math.min(1, 0.22 * dtFrames));
      this.dragTiltTarget = lerp(this.dragTiltTarget, 0, Math.min(1, 0.14 * dtFrames));
      this.dragBoost = lerp(this.dragBoost, 0, Math.min(1, 0.12 * dtFrames));

      // Natural asynchronous eye blinks + occasional polite idle butler habits
      const nowMs = performance.now();
      for (let i = 0; i < 3; i++) {
        if (nowMs >= this.blinkTimers[i]) {
          this.blinkStarts[i] = nowMs;
          this.blinkTimers[i] = nowMs + 2800 + Math.random() * 4400;
        }
      }
      if (this.idleHabit && nowMs - this.idleHabit.startMs >= this.idleHabit.durationMs) {
        this.idleHabit = null;
      }
      if (
        !this.idleHabit &&
        !this.emote &&
        (this.state === 'idle' || this.state === 'offline') &&
        nowMs >= this.nextIdleHabitAt
      ) {
        const habits = ['glance', 'polish', 'hiccup'];
        const chosen = habits[Math.floor(Math.random() * habits.length)];
        this.idleHabit = { kind: chosen, startMs: nowMs, durationMs: chosen === 'hiccup' ? 950 : 1850 };
        this.nextIdleHabitAt = nowMs + 26000 + Math.random() * 22000;
      }

      // Advance plasma thruster spark particles
      for (const sp of this.sparks) {
        sp.life += (0.025 + this.smoothAudio * 0.03 + this.dragBoost * 0.03) * dtFrames;
        sp.y += (sp.vy + this.smoothAudio * 1.4 + this.dragBoost * 1.5) * dtFrames;
        if (sp.life >= 1) {
          sp.life = 0;
          sp.x = (Math.random() - 0.5) * 16;
          sp.y = 54 + Math.random() * 8;
          sp.vy = 0.65 + Math.random() * 0.85;
        }
      }

      const speed =
        this.state === 'thinking' ||
        this.state === 'acting' ||
        this.state === 'searching' ||
        this.state === 'painting'
          ? 0.068
          : this.state === 'speaking' || this.state === 'listening'
          ? 0.045 + this.smoothAudio * 0.08
          : 0.028;
      this.time += speed * dtFrames;

      if (this.style === 'glass-orb') {
        this.renderGlassOrb();
      } else {
        this.renderMrHandy();
      }
      this.renderWorkerSprites();
    }

    // ==================== ANIMATED 3-ARMED MR. HANDY BUTLER ROBOT ====================
    renderMrHandy() {
      const ctx = this.ctx;
      const w = this.canvas.width;
      const h = this.canvas.height;
      ctx.clearRect(0, 0, w, h);

      const scale = w / 240;
      const emote = this.getEmoteProgress();

      let emoteRot = 0;
      let emoteOffsetY = 0;
      let emoteScale = 1;
      let emoteArmBoost = 0;
      let winkCenter = false;

      if (emote) {
        const s = Math.sin(emote.t * Math.PI);
        if (emote.kind === 'spin') {
          const eased = emote.t < 0.5 ? 2 * emote.t * emote.t : 1 - Math.pow(-2 * emote.t + 2, 2) / 2;
          emoteRot = eased * Math.PI * 2;
          emoteOffsetY = -s * 12;
          emoteScale = 1 + s * 0.06;
        } else if (emote.kind === 'bow') {
          emoteRot = s * 0.24;
          emoteOffsetY = s * 10;
          emoteArmBoost = s * 18;
          winkCenter = emote.t > 0.2 && emote.t < 0.78;
        } else if (emote.kind === 'wave') {
          emoteOffsetY = -Math.abs(Math.sin(emote.t * Math.PI * 2)) * 16;
          emoteRot = Math.sin(emote.t * Math.PI * 4) * 0.08;
          emoteArmBoost = Math.sin(emote.t * Math.PI * 6) * 20;
        }
      }

      let habitOffsetY = 0;
      let habitRot = 0;
      let habitLookX = 0;
      let habitPolish = 0;
      if (this.idleHabit && !emote) {
        const ht = Math.min(1, (performance.now() - this.idleHabit.startMs) / this.idleHabit.durationMs);
        if (this.idleHabit.kind === 'glance') {
          habitLookX = Math.sin(ht * Math.PI * 2) * 0.85;
        } else if (this.idleHabit.kind === 'polish') {
          habitPolish = Math.sin(ht * Math.PI);
          habitRot = -habitPolish * 0.06;
        } else if (this.idleHabit.kind === 'hiccup') {
          habitOffsetY = ht < 0.35 ? Math.sin((ht / 0.35) * Math.PI) * 7 : -Math.sin(((ht - 0.35) / 0.65) * Math.PI) * 9;
          habitRot = Math.sin(ht * Math.PI * 3) * 0.07;
        }
      }

      const bob = Math.sin(this.time * 1.45) * 4.5 + this.smoothAudio * -4 + emoteOffsetY + habitOffsetY;
      const sway = Math.sin(this.time * 0.9) * 0.03 + emoteRot + this.dragTilt + habitRot;

      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(120, 108 + bob);
      ctx.scale(emoteScale, emoteScale);
      ctx.rotate(sway);

      const energy = this.smoothAudio;
      const busy =
        this.state === 'acting' ||
        this.state === 'thinking' ||
        this.state === 'searching' ||
        this.state === 'painting'
          ? 1
          : 0;

      // 1. Soft state aura halo
      const haloR = 96 + energy * 18 + (emote ? 12 : 0);
      const halo = ctx.createRadialGradient(0, 0, 22, 0, 0, haloR);
      halo.addColorStop(0, rgba(this.cur.glow, 0.4 + energy * 0.3));
      halo.addColorStop(0.55, rgba(this.cur.c2, 0.15 + energy * 0.1));
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, Math.PI * 2);
      ctx.fill();

      // ==================== DISTINCT ACTIVITY ANIMATIONS ====================
      if (this.state === 'thinking') {
        ctx.save();
        ctx.rotate(this.time * 0.8);
        ctx.setLineDash([5, 8]);
        ctx.strokeStyle = rgba(this.cur.c3, 0.62);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 88, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 3; i++) {
          const a = this.time * 1.9 + (i * Math.PI * 2) / 3;
          const ox = Math.cos(a) * 88;
          const oy = Math.sin(a) * 88;
          ctx.fillStyle = i === 0 ? '#ffe58f' : rgba(this.cur.c3, 0.95);
          ctx.beginPath();
          ctx.arc(ox, oy, 5.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (this.state === 'painting') {
        const colors = ['#ffd86b', '#ff70c8', '#56f0ff', '#9c7cff', '#64ffb8'];
        for (let i = 0; i < 7; i++) {
          const a = this.time * 2.4 + (i * Math.PI * 2) / 7;
          const dist = 78 + Math.sin(this.time * 3 + i) * 12;
          const sx = Math.cos(a) * dist;
          const sy = Math.sin(a) * dist;
          const sz = 4 + Math.sin(this.time * 5 + i) * 2.2;
          ctx.fillStyle = colors[i % colors.length];
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1.5, sz), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (energy > 0.04 || this.state === 'listening' || this.state === 'looking' || this.state === 'acting') {
        ctx.save();
        ctx.beginPath();
        const rBase = 84 + energy * 10;
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          const wave = Math.sin(a * 6 + this.time * 3.5) * (2.2 + energy * 7);
          const rr = rBase + wave;
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = rgba(this.cur.c3, Math.min(0.82, 0.4 + energy * 0.7));
        ctx.lineWidth = 2.4 + energy * 1.8;
        ctx.stroke();
        ctx.restore();
      }

      // 2. Animated Plasma Hover Thruster Flame + Rising Ember Sparks
      const flicker = Math.sin(this.time * 9.5) * 4 + Math.cos(this.time * 15) * 2.5;
      const emoteJet = (emote ? 16 : 0) + this.dragBoost * 18;
      const flameLen = 36 + energy * 24 + busy * 10 + emoteJet + flicker;
      const flameGrad = ctx.createLinearGradient(0, 52, 0, 52 + flameLen);
      flameGrad.addColorStop(0, '#ffffff');
      flameGrad.addColorStop(0.28, '#ffd97a');
      flameGrad.addColorStop(0.65, this.state === 'listening' ? '#38f5b8' : '#ff9428');
      flameGrad.addColorStop(1, 'rgba(56, 212, 255, 0)');

      ctx.fillStyle = flameGrad;
      ctx.beginPath();
      ctx.moveTo(-11, 52);
      ctx.quadraticCurveTo(-13, 52 + flameLen * 0.55, 0, 52 + flameLen);
      ctx.quadraticCurveTo(13, 52 + flameLen * 0.55, 11, 52);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-5.5, 52);
      ctx.quadraticCurveTo(0, 52 + flameLen * 0.65, 5.5, 52);
      ctx.closePath();
      ctx.fill();

      // Subtle thruster plasma sparks
      for (const sp of this.sparks) {
        const a = Math.max(0, (1 - sp.life) * (0.45 + energy * 0.4 + this.dragBoost * 0.4));
        ctx.fillStyle = this.state === 'listening' ? `rgba(88, 255, 200, ${a})` : `rgba(255, 212, 118, ${a})`;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y + flameLen * 0.25, Math.max(0.8, 2.2 * (1 - sp.life)), 0, Math.PI * 2);
        ctx.fill();
      }

      // Thruster Nozzle
      ctx.fillStyle = '#334154';
      ctx.strokeStyle = '#111824';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-16, 40);
      ctx.lineTo(16, 40);
      ctx.lineTo(12, 54);
      ctx.lineTo(-12, 54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 3. Three Articulated Utility Arms
      const armWave = Math.sin(this.time * (2.1 + busy * 2.4)) * (5 + energy * 9 + busy * 7);
      const armWave2 = Math.cos(this.time * (1.8 + busy * 2.2)) * (4 + energy * 8 + busy * 6);

      const drawJoint = (x, y, r = 5.2) => {
        ctx.fillStyle = '#9db1c4';
        ctx.strokeStyle = '#131b28';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };

      const drawSegment = (x1, y1, x2, y2, width = 7) => {
        ctx.strokeStyle = '#131b28';
        ctx.lineWidth = width + 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = '#c5d4e2';
        ctx.lineWidth = width - 0.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };

      // Left Arm (Glowing Holographic Scanner)
      const scanSweep = this.state === 'searching' || this.state === 'looking' ? Math.sin(this.time * 3.6) * 16 : 0;
      const lx1 = -32, ly1 = 28;
      const lx2 = -58, ly2 = 52 + armWave * 0.4;
      const lx3 = -72, ly3 = 24 - armWave * 0.8 + scanSweep - emoteArmBoost * 0.5;
      drawSegment(lx1, ly1, lx2, ly2, 6.5);
      drawSegment(lx2, ly2, lx3, ly3, 5.5);
      drawJoint(lx1, ly1, 6);
      drawJoint(lx2, ly2, 5);

      if (this.state === 'searching' || this.state === 'looking') {
        ctx.save();
        const beamGrad = ctx.createLinearGradient(lx3 - 10, ly3, lx3 - 55, ly3 + scanSweep * 0.6);
        beamGrad.addColorStop(0, 'rgba(92, 245, 255, 0.72)');
        beamGrad.addColorStop(1, 'rgba(92, 245, 255, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(lx3 - 10, ly3 - 4);
        ctx.lineTo(lx3 - 52, ly3 - 26 + scanSweep * 0.5);
        ctx.lineTo(lx3 - 52, ly3 + 22 + scanSweep * 0.5);
        ctx.lineTo(lx3 - 10, ly3 + 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.fillStyle = '#4e6076';
      ctx.strokeStyle = '#131b28';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(lx3 - 4, ly3 - 2, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgba(this.cur.c3, 0.95);
      ctx.beginPath();
      ctx.arc(lx3 - 7, ly3 - 2, 5.4, 0, Math.PI * 2);
      ctx.fill();

      // Right Arm (Precision Articulated Pincer Claw — raises to polish dome during idle habit!)
      const rx1 = 32, ry1 = 28;
      const polishSweep = habitPolish > 0 ? Math.sin(this.time * 8) * 9 * habitPolish : 0;
      const rx2 = 58 - habitPolish * 14, ry2 = 50 - armWave2 * 0.4 - habitPolish * 36;
      const rx3 = 72 - habitPolish * 58 + polishSweep, ry3 = 22 + armWave2 * 0.8 - emoteArmBoost - habitPolish * 54;
      drawSegment(rx1, ry1, rx2, ry2, 6.5);
      drawSegment(rx2, ry2, rx3, ry3, 5.5);
      drawJoint(rx1, ry1, 6);
      drawJoint(rx2, ry2, 5);
      ctx.strokeStyle = '#131b28';
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(rx3, ry3);
      ctx.lineTo(rx3 + 11, ry3 - 10);
      ctx.moveTo(rx3, ry3);
      ctx.lineTo(rx3 + 13, ry3 + 4);
      ctx.stroke();
      ctx.strokeStyle = '#d4e2ee';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(rx3, ry3);
      ctx.lineTo(rx3 + 11, ry3 - 10);
      ctx.moveTo(rx3, ry3);
      ctx.lineTo(rx3 + 13, ry3 + 4);
      ctx.stroke();
      drawJoint(rx3, ry3, 4.5);

      // Center Front Arm (Tidy Utility Wrench)
      const cx1 = -4, cy1 = 34;
      const cx2 = -18, cy2 = 64 + armWave2 * 0.3;
      const cx3 = 6, cy3 = 54 + armWave * 0.4;
      drawSegment(cx1, cy1, cx2, cy2, 6);
      drawSegment(cx2, cy2, cx3, cy3, 5);
      drawJoint(cx1, cy1, 5.5);
      drawJoint(cx2, cy2, 4.8);
      drawJoint(cx3, cy3, 4.5);

      // 4. Spherical Retro-Chrome Chassis Body (uses cached metallic gradient)
      const bodyR = 45;
      ctx.fillStyle = this.cachedBodyGrad;
      ctx.strokeStyle = '#121a26';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 2, bodyR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#47596d';
      ctx.strokeStyle = '#121a26';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-41, 22, 82, 9, 4);
      ctx.fill();
      ctx.stroke();

      // Subtle brushed-chrome theme rim light + 5 collar rivets
      ctx.strokeStyle = rgba(this.cur.c3, 0.34 + energy * 0.25);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 2, bodyR - 2, -Math.PI * 0.82, -Math.PI * 0.12);
      ctx.stroke();
      ctx.fillStyle = '#a8bdd0';
      for (const rvx of [-31, -16, 0, 16, 31]) {
        ctx.beginPath();
        ctx.arc(rvx, 26.5, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Glowing Chest Voice Equalizer
      ctx.save();
      ctx.fillStyle = '#111926';
      ctx.beginPath();
      ctx.roundRect(-18, -3, 36, 16, 7);
      ctx.fill();
      ctx.strokeStyle = rgba(this.cur.c3, 0.8);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      for (let i = 0; i < 5; i++) {
        const phase = Math.sin(this.time * 5.8 + i * 1.15) * 0.5 + 0.5;
        const barH =
          3 +
          (energy * 9 + (busy || this.state === 'speaking' || this.state === 'listening' ? 3.5 : 0.8)) *
            phase;
        const bx = -12 + i * 6;
        ctx.fillStyle = rgba(this.cur.c3, 0.96);
        ctx.beginPath();
        ctx.roundRect(bx - 1.5, 5 - barH / 2, 3, Math.min(11, barH), 1.5);
        ctx.fill();
      }
      ctx.restore();

      // Specular chrome highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-16, -21, 14, 7, -0.45, 0, Math.PI * 2);
      ctx.fill();

      // 5. Three Optical Camera Eye Stalks (with cursor-tracking iris + natural async blinking)
      const nowBlinkMs = performance.now();
      const drawEyeStalk = (baseX, baseY, headX, headY, headR, isCenter, eyeIdx) => {
        ctx.strokeStyle = '#121a26';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(baseX, baseY);
        ctx.quadraticCurveTo((baseX + headX) / 2, baseY - 14, headX, headY);
        ctx.stroke();
        ctx.strokeStyle = '#aabccb';
        ctx.lineWidth = 4;
        ctx.stroke();

        const housingGrad = ctx.createRadialGradient(headX - 4, headY - 4, 2, headX, headY, headR);
        housingGrad.addColorStop(0, '#eef6fc');
        housingGrad.addColorStop(0.6, '#8fa3b6');
        housingGrad.addColorStop(1, '#3d4c5d');
        ctx.fillStyle = housingGrad;
        ctx.strokeStyle = '#121a26';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(headX, headY, headR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#0c131d';
        ctx.beginPath();
        ctx.arc(headX, headY, headR * 0.68, 0, Math.PI * 2);
        ctx.fill();

        const blinkAge = nowBlinkMs - (this.blinkStarts[eyeIdx] || 0);
        const isBlinking = blinkAge >= 0 && blinkAge < 135;
        if ((isCenter && winkCenter) || isBlinking) {
          ctx.strokeStyle = rgba(this.cur.c3, 0.98);
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          if (isCenter && winkCenter) {
            ctx.arc(headX, headY + 2, headR * 0.42, Math.PI * 1.15, Math.PI * 1.85);
          } else {
            ctx.moveTo(headX - headR * 0.42, headY);
            ctx.lineTo(headX + headR * 0.42, headY);
          }
          ctx.stroke();
          return;
        }

        const scanOffset = this.state === 'searching' || this.state === 'thinking'
          ? Math.sin(this.time * 2.6) * headR * 0.24
          : 0;
        const maxShift = headR * 0.22;
        const gx = Math.max(-maxShift, Math.min(maxShift, (this.lookX + habitLookX) * maxShift + scanOffset));
        const gy = Math.max(-maxShift, Math.min(maxShift, this.lookY * maxShift));
        const ix = headX + gx;
        const iy = headY + gy;

        const stateScale = this.state === 'thinking' ? 0.86 : this.state === 'listening' || this.state === 'error' ? 1.12 : 1.0;
        const irisR = headR * (0.44 + energy * 0.13) * stateScale;
        const irisGrad = ctx.createRadialGradient(ix, iy, 1, ix, iy, irisR);
        irisGrad.addColorStop(0, '#ffffff');
        irisGrad.addColorStop(0.45, rgba(this.cur.c3, 0.98));
        irisGrad.addColorStop(1, rgba(this.cur.c1, 0.9));
        ctx.fillStyle = irisGrad;
        ctx.beginPath();
        ctx.arc(ix, iy, irisR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(ix - irisR * 0.32, iy - irisR * 0.32, isCenter ? 2.5 : 1.9, 0, Math.PI * 2);
        ctx.fill();
      };

      const eyeBob = Math.sin(this.time * 1.8) * 1.5;
      drawEyeStalk(-24, -34, -44, -56 + eyeBob, 14, false, 0);
      drawEyeStalk(24, -34, 44, -56 - eyeBob, 14, false, 1);
      drawEyeStalk(0, -40, 0, -68 + eyeBob * 0.6, 17, true, 2);

      if (emote && (emote.kind === 'spin' || emote.kind === 'wave')) {
        const alpha = Math.sin(emote.t * Math.PI);
        ctx.fillStyle = `rgba(255, 240, 140, ${alpha})`;
        for (let i = 0; i < 4; i++) {
          const a = emote.t * 4 + (i * Math.PI) / 2;
          const sx = Math.cos(a) * 86;
          const sy = Math.sin(a) * 76 - 10;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.2 * alpha, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    // ==================== CLASSIC FLUID GLASS ORB OPTION ====================
    renderGlassOrb() {
      const ctx = this.ctx;
      const w = this.canvas.width;
      const h = this.canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const emote = this.getEmoteProgress();

      ctx.clearRect(0, 0, w, h);

      const bounce = emote ? Math.sin(emote.t * Math.PI * 2) * 10 : 0;
      const baseR = w * 0.31;
      const breathe = Math.sin(this.time * 1.4) * 2.4;
      const audioExpand = this.smoothAudio * 12 + (emote ? Math.sin(emote.t * Math.PI) * 8 : 0);
      const radius = baseR + breathe + audioExpand;

      const haloR = radius * (1.58 + this.smoothAudio * 0.28);
      const halo = ctx.createRadialGradient(cx, cy + bounce, radius * 0.55, cx, cy + bounce, haloR);
      halo.addColorStop(0, rgba(this.cur.glow, 0.44 + this.smoothAudio * 0.28));
      halo.addColorStop(0.55, rgba(this.cur.c2, 0.16 + this.smoothAudio * 0.12));
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy + bounce, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Activity rings on Glass Orb so users get full state feedback in both styles!
      if (this.state === 'thinking') {
        ctx.save();
        ctx.translate(cx, cy + bounce);
        ctx.rotate(this.time * 0.85);
        ctx.setLineDash([5, 7]);
        ctx.strokeStyle = rgba(this.cur.c3, 0.65);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, radius * 1.24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 3; i++) {
          const a = this.time * 1.9 + (i * Math.PI * 2) / 3;
          ctx.fillStyle = i === 0 ? '#ffe58f' : rgba(this.cur.c3, 0.95);
          ctx.beginPath();
          ctx.arc(Math.cos(a) * radius * 1.24, Math.sin(a) * radius * 1.24, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (this.state === 'searching' || this.state === 'looking') {
        ctx.save();
        ctx.translate(cx, cy + bounce);
        ctx.rotate(this.time * 2.2);
        ctx.strokeStyle = rgba(this.cur.c3, 0.8);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, radius * 1.22, 0, Math.PI * 0.65);
        ctx.stroke();
        ctx.restore();
      } else if (this.state === 'painting') {
        const colors = ['#ffd86b', '#ff70c8', '#56f0ff', '#9c7cff', '#64ffb8'];
        for (let i = 0; i < 6; i++) {
          const a = this.time * 2.4 + (i * Math.PI * 2) / 6;
          const dist = radius * 1.24 + Math.sin(this.time * 3 + i) * 6;
          ctx.fillStyle = colors[i % colors.length];
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * dist, cy + bounce + Math.sin(a) * dist, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (this.state === 'acting') {
        ctx.save();
        ctx.strokeStyle = rgba(this.cur.c3, 0.78);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy + bounce, radius * (1.18 + Math.sin(this.time * 4) * 0.05), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy + bounce, radius, 0, Math.PI * 2);
      ctx.clip();

      const coreGrad = ctx.createRadialGradient(
        cx - radius * 0.25,
        cy + bounce - radius * 0.3,
        radius * 0.1,
        cx,
        cy + bounce,
        radius * 1.15
      );
      coreGrad.addColorStop(0, rgba(this.cur.c3, 0.92));
      coreGrad.addColorStop(0.5, rgba(this.cur.c1, 0.88));
      coreGrad.addColorStop(1, rgba(this.cur.c2, 0.94));
      ctx.fillStyle = coreGrad;
      ctx.fillRect(cx - radius, cy + bounce - radius, radius * 2, radius * 2);
      ctx.restore();

      const rim = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
      rim.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
      rim.addColorStop(0.5, rgba(this.cur.c3, 0.32));
      rim.addColorStop(1, rgba(this.cur.c2, 0.65));
      ctx.strokeStyle = rim;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + bounce, radius - 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  window.FluidGlassOrb = FluidGlassOrb;
})();
