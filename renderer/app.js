/**
 * Mr. Handy Main Renderer Controller — Alpha v0.2
 * - Anti-cutoff manual PTT activityStart/activityEnd + configurable AUTO pause tolerance
 * - Live "Heard You" whisper bubble + distinct thinking/searching/painting/acting animations
 * - Automatic & voice-triggered Deep Thinker escalation (Gemini 4 Carbon / Neon)
 * - Interactive 3-emote butler animations + built-in How to Use Guide tab
 */
(async function () {
  const aura = window.aura;

  // DOM refs
  const orbStage = document.getElementById('orb-stage');
  const orbWrapper = document.getElementById('orb-wrapper');
  const orbCanvas = document.getElementById('orb-canvas');
  const orbStatusPill = document.getElementById('orb-status-pill');
  const orbTicker = document.getElementById('orb-ticker');
  const orbTimerChip = document.getElementById('orb-timer-chip');
  const orbBadge = document.getElementById('orb-badge');

  const btnMic = document.getElementById('btn-mic');
  const btnStopSpeech = document.getElementById('btn-stop-speech');
  const btnEye = document.getElementById('btn-eye');
  const btnMode = document.getElementById('btn-mode');
  const btnSettings = document.getElementById('btn-settings');

  const mediaCard = document.getElementById('media-card');
  const mediaTitle = document.getElementById('media-title');
  const mediaBody = document.getElementById('media-body');
  const mediaCaption = document.getElementById('media-caption');
  const mediaProgress = document.getElementById('media-progress');
  const btnMediaCopy = document.getElementById('btn-media-copy');
  const btnMediaWarroom = document.getElementById('btn-media-warroom');
  const btnMediaFolder = document.getElementById('btn-media-folder');
  const btnMediaPin = document.getElementById('btn-media-pin');
  const btnMediaExpand = document.getElementById('btn-media-expand');
  const btnMediaClose = document.getElementById('btn-media-close');

  const historyPanel = document.getElementById('history-panel');
  const miniOrbSlot = document.getElementById('mini-orb-slot');
  const panelSubtitle = document.getElementById('panel-subtitle');
  const btnPanelMic = document.getElementById('btn-panel-mic');
  const btnPanelStopSpeech = document.getElementById('btn-panel-stop-speech');
  const btnPanelEye = document.getElementById('btn-panel-eye');
  const btnPanelWarroom = document.getElementById('btn-panel-warroom');
  const btnPanelHelp = document.getElementById('btn-panel-help');
  const btnPanelClear = document.getElementById('btn-panel-clear');
  const btnPanelSettings = document.getElementById('btn-panel-settings');
  const btnPanelCollapse = document.getElementById('btn-panel-collapse');
  const btnPanelMode = document.getElementById('btn-panel-mode');
  const btnPttToggle = document.getElementById('btn-ptt-toggle');
  const metricsCloud = document.getElementById('metrics-cloud');
  const metricsLocal = document.getElementById('metrics-local');
  const chatFeed = document.getElementById('chat-feed');
  const chatEmptyHint = document.getElementById('chat-empty-hint');
  const interimBar = document.getElementById('interim-bar');
  const visualsGrid = document.getElementById('visuals-grid');
  const visualsCount = document.getElementById('visuals-count');
  const agentsCount = document.getElementById('agents-count');
  const agentsList = document.getElementById('agents-list');
  const agentForm = document.getElementById('agent-form');
  const agentKind = document.getElementById('agent-kind');
  const agentMinutes = document.getElementById('agent-minutes');
  const agentLocal = document.getElementById('agent-local');
  const agentPrompt = document.getElementById('agent-prompt');
  const pcActiveBar = document.getElementById('pc-active-bar');
  const btnStopPc = document.getElementById('btn-stop-pc');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');

  const approvalBanner = document.getElementById('approval-banner');
  const approvalTask = document.getElementById('approval-task');
  const btnApproveYes = document.getElementById('btn-approve-yes');
  const btnApproveAuto = document.getElementById('btn-approve-auto');
  const btnApproveNo = document.getElementById('btn-approve-no');

  const wizardPanel = document.getElementById('wizard-panel');
  const btnWizardClose = document.getElementById('btn-wizard-close');
  const btnRescan = document.getElementById('btn-rescan');
  const btnCheckUpdate = document.getElementById('btn-check-update');
  const updateBanner = document.getElementById('update-banner');
  const updateBannerText = document.getElementById('update-banner-text');
  const btnBannerUpdate = document.getElementById('btn-banner-update');
  const btnBannerNotes = document.getElementById('btn-banner-notes');
  const btnBannerDismiss = document.getElementById('btn-banner-dismiss');
  const updateProgressWrap = document.getElementById('update-progress-wrap');
  const updateProgressFill = document.getElementById('update-progress-fill');
  const checkAutoUpdate = document.getElementById('check-auto-update');
  const checkAutoDownload = document.getElementById('check-auto-download');
  const btnCopyDebug = document.getElementById('btn-copy-debug');
  const debugFeedback = document.getElementById('debug-feedback');
  const btnOpenAiStudio = document.getElementById('btn-open-aistudio');
  const btnTestKey = document.getElementById('btn-test-key');
  const inputGeminiKey = document.getElementById('input-gemini-key');
  const keyFeedback = document.getElementById('key-feedback');
  const selectExtProvider = document.getElementById('select-ext-provider');
  const inputExtFastModel = document.getElementById('input-ext-fast-model');
  const selectExtPriceFilter = document.getElementById('select-ext-price-filter');
  const checkExtAutoRoute = document.getElementById('check-ext-autoroute');
  const inputExtModel = document.getElementById('input-ext-model');
  const inputExtUrl = document.getElementById('input-ext-url');
  const inputExtKey = document.getElementById('input-ext-key');
  const checkWakeWord = document.getElementById('check-wake-word');
  const inputWakePhrase = document.getElementById('input-wake-phrase');
  const rangeWakeSens = document.getElementById('range-wake-sens');
  const wakeSensVal = document.getElementById('wake-sens-val');

  const hotkeyDisplay = document.getElementById('hotkey-display');
  const hotkeyStatusBadge = document.getElementById('hotkey-status-badge');
  const hotkeyFeedback = document.getElementById('hotkey-feedback');
  const btnRecordHotkey = document.getElementById('btn-record-hotkey');
  const btnResetHotkey = document.getElementById('btn-reset-hotkey');

  const selectMicDevice = document.getElementById('select-mic-device');
  const btnRefreshMics = document.getElementById('btn-refresh-mics');
  const btnTestMic = document.getElementById('btn-test-mic');
  const micMeterFill = document.getElementById('mic-meter-fill');

  const selectMode = document.getElementById('select-mode');
  const selectVoiceMode = document.getElementById('select-voice-mode');
  const selectPauseTolerance = document.getElementById('select-pause-tolerance');
  const selectVoiceBrevity = document.getElementById('select-voice-brevity');
  const checkMemoryInject = document.getElementById('check-memory-inject');
  const btnOpenMemoryFolder = document.getElementById('btn-open-memory-folder');
  const btnToggleAddMemory = document.getElementById('btn-toggle-add-memory');
  const memoryAddForm = document.getElementById('memory-add-form');
  const inputMemTitle = document.getElementById('input-mem-title');
  const selectMemCategory = document.getElementById('select-mem-category');
  const inputMemDetails = document.getElementById('input-mem-details');
  const btnCancelAddMemory = document.getElementById('btn-cancel-add-memory');
  const memoryList = document.getElementById('memory-list');
  const inputMemSearch = document.getElementById('input-mem-search');
  const selectMemFilter = document.getElementById('select-mem-filter');
  const memPendingPill = document.getElementById('mem-pending-pill');
  const logsErrorPill = document.getElementById('logs-error-pill');
  const logsListEl = document.getElementById('logs-list');
  const logsFeedbackEl = document.getElementById('logs-feedback');
  const inputLogsSearch = document.getElementById('input-logs-search');
  const selectLogsFilter = document.getElementById('select-logs-filter');
  const btnLogsCopyAll = document.getElementById('btn-logs-copy-all');
  const btnLogsCopyErr = document.getElementById('btn-logs-copy-err');
  const btnLogsOpen = document.getElementById('btn-logs-open');
  const btnLogsClear = document.getElementById('btn-logs-clear');
  const profLocation = document.getElementById('prof-location');
  const profBrowser = document.getElementById('prof-browser');
  const profMusic = document.getElementById('prof-music');
  const profUnits = document.getElementById('prof-units');
  const btnSaveProfile = document.getElementById('btn-save-profile');
  const btnFetchExtModels = document.getElementById('btn-fetch-ext-models');
  const btnAiRecommendModels = document.getElementById('btn-ai-recommend-models');
  const selectExtFetchedModel = document.getElementById('select-ext-fetched-model');
  const btnSetExtFast = document.getElementById('btn-set-ext-fast');
  const btnSetExtSmart = document.getElementById('btn-set-ext-smart');
  const extFetchFeedback = document.getElementById('ext-fetch-feedback');
  const extRecommendBox = document.getElementById('ext-recommend-box');
  const extRecommendText = document.getElementById('ext-recommend-text');
  const btnApplyRecFast = document.getElementById('btn-apply-rec-fast');
  const btnApplyRecFree = document.getElementById('btn-apply-rec-free');
  const routinesListEl = document.getElementById('routines-list');
  const inputRoutineName = document.getElementById('input-routine-name');
  const inputRoutineTrigger = document.getElementById('input-routine-trigger');
  const inputRoutineSteps = document.getElementById('input-routine-steps');
  const btnAddRoutine = document.getElementById('btn-add-routine');
  const selectGeminiVoice = document.getElementById('select-gemini-voice');
  const selectGeminiAccent = document.getElementById('select-gemini-accent');
  const selectOfflineVoice = document.getElementById('select-offline-voice');
  const inputPersona = document.getElementById('input-persona');

  const selectAvatarStyle = document.getElementById('select-avatar-style');
  const selectAvatarSize = document.getElementById('select-avatar-size');
  const rangeOpacity = document.getElementById('range-opacity');
  const opacityVal = document.getElementById('opacity-val');
  const rangeCollapse = document.getElementById('range-collapse');
  const collapseVal = document.getElementById('collapse-val');
  const checkStartup = document.getElementById('check-startup');
  const checkSaveHistory = document.getElementById('check-save-history');
  const checkMouseAbort = document.getElementById('check-mouse-abort');
  const checkQwenWeb = document.getElementById('check-qwen-web');
  const checkSmartEye = document.getElementById('check-smart-eye');
  const checkActiveApp = document.getElementById('check-active-app');
  const inputSaveDir = document.getElementById('input-save-dir');
  const btnBrowseFolder = document.getElementById('btn-browse-folder');
  const selectMonitorMode = document.getElementById('select-monitor-mode');
  const selectDeepModel = document.getElementById('select-deep-model');
  const selectDesktopModel = document.getElementById('select-desktop-model');
  const selectImgTier = document.getElementById('select-img-tier');
  const inputLmUrl = document.getElementById('input-lm-url');
  const inputLmModel = document.getElementById('input-lm-model');
  const selectAgApproval = document.getElementById('select-ag-approval');
  const btnSaveLaunch = document.getElementById('btn-save-launch');
  const btnQuit = document.getElementById('btn-quit');

  // App state
  let settings = await aura.getSettings();
  let hotkeyInfo = await aura.getHotkeyStatus();
  let lastScan = null;
  let currentView = settings.setupCompleted ? 'orb' : 'wizard';
  let liveConnected = false;
  let autoMicActive = false;
  let offlineAutoActive = false;
  let wakeSessionActive = false;
  let wakeAutoSleepTimer = null;
  let wakePriorVoiceMode = null;
  let connectingPromise = null;
  let pttDesired = false;
  let pttRecording = false;
  let continuousEye = false;
  let eyeTimer = null;
  let statusClearTimer = null;
  let currentApprovalId = null;
  let currentMediaFilePath = '';
  let currentVisualPayload = null;
  let recordingHotkey = false;
  let testingMic = false;
  let pendingHotkey = settings.pttHotkey || 'CommandOrControl+Space';
  let selectedTheme = settings.theme || 'slate';

  // Media auto-collapse state
  let mediaTimer = null;
  let mediaPinned = false;
  let mediaHovered = false;
  let mediaRemainingMs = 0;
  let mediaTotalMs = 8000;

  // Session metrics
  const metrics = {
    audioInSec: 0,
    audioOutSec: 0,
    images: 0,
    searches: 0,
    deepThinks: 0,
    localQwenCalls: 0,
    pcTasks: 0,
  };

  function renderMetrics() {
    const totalMin = (metrics.audioInSec + metrics.audioOutSec) / 60;
    const estCost =
      (metrics.audioInSec / 60) * 0.005 +
      (metrics.audioOutSec / 60) * 0.018 +
      metrics.images * 0.02 +
      metrics.deepThinks * 0.01;
    metricsCloud.textContent = `Live: ${totalMin.toFixed(1)}m • ${metrics.images} img • ${metrics.deepThinks} deep (~$${estCost.toFixed(2)})`;
    metricsLocal.textContent = `Local Qwen: ${metrics.localQwenCalls} ($0) • PC: ${metrics.pcTasks}`;
  }

  function pauseToleranceToMs(tol) {
    if (tol === 'quick') return 700;
    if (tol === 'patient') return 2200;
    return 1300;
  }

  const chatHistory = [];
  const persistedLog = [];
  const visualsHistory = [];
  let pendingLiveActivityStart = false;
  let pendingLiveChunks = [];
  let pendingLiveSendEnd = false;
  const TRAILING_SILENCE_B64 = btoa(String.fromCharCode(...new Uint8Array(4800)));

  // Initialize Avatar & Audio Engine
  const orb = new window.FluidGlassOrb(orbCanvas);
  orb.setStyle(settings.avatarStyle || 'mr-handy');

  const audio = new window.AuraAudioEngine({
    onAudioChunk: (b64) => {
      if (liveConnected) aura.liveSendAudio(b64);
      else pendingLiveChunks.push(b64);
    },
    onSpeechEnd: () => {
      const isPtt = settings.voiceInputMode !== 'handsfree';
      if (liveConnected) {
        aura.liveSendAudio(TRAILING_SILENCE_B64);
        if (isPtt) aura.liveActivityEnd();
        else aura.liveSendAudioEnd();
      } else {
        pendingLiveSendEnd = true;
      }
    },
    onOfflineAudioCaptured: (b64Pcm16k) => void handleOfflineAudioCaptured(b64Pcm16k),
    onAmplitude: (lvl) => orb.setAudioLevel(lvl),
    onPlaybackEnded: () => {
      setSpeakingButtons(false);
      if (orb.state === 'speaking') {
        const autoOn =
          (settings.mode === 'gemini-live' && autoMicActive) ||
          (settings.mode !== 'gemini-live' && offlineAutoActive);
        if (autoOn) {
          orb.setState('listening');
          showStatus(
            settings.mode === 'gemini-live'
              ? '● AUTO LISTENING'
              : settings.mode === 'external-api'
                ? '● EXTERNAL AUTO LISTENING'
                : '● LOCAL AUTO LISTENING',
            0,
            { listening: true }
          );
          if (wakeSessionActive) {
            scheduleWakeAutoSleep(9000);
          }
        } else {
          orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
          orbStatusPill.classList.add('hidden');
          orbStatusPill.classList.remove('listening-live');
          panelSubtitle.textContent = 'Click robot to minimize • Esc stops voice';
        }
      }
    },
  });
  audio.setVadThreshold(settings.vadSensitivity);
  audio.setHangoverMs(pauseToleranceToMs(settings.pauseTolerance));
  audio.setPttMode(settings.voiceInputMode !== 'handsfree');
  audio.setOfflineMode(settings.mode === 'offline-local');
  audio.setDeviceId(settings.micDeviceId || '');

  function formatHotkeyLabel(acc) {
    return String(acc || 'Ctrl+Space')
      .replace(/CommandOrControl/gi, 'Ctrl')
      .replace(/Control/gi, 'Ctrl');
  }

  function applyTheme(theme) {
    selectedTheme = theme || 'slate';
    document.body.dataset.theme = selectedTheme;
    orb.setTheme(selectedTheme);
    document.querySelectorAll('#theme-swatches .swatch').forEach((s) => {
      s.classList.toggle('active', s.dataset.theme === selectedTheme);
    });
  }

  function applyAvatarAppearance(style, size) {
    orb.setStyle(style || 'mr-handy');
    document.body.dataset.avatarSize = size || 'medium';
  }

  function applyPanelOpacity(pct) {
    const val = Math.max(80, Math.min(100, Number(pct) || 96));
    document.documentElement.style.setProperty('--panel-alpha', (val / 100).toFixed(2));
    opacityVal.textContent = `${val}%`;
  }

  function applyCollapseLabel(sec) {
    const n = Math.max(0, Math.min(30, Number(sec)));
    collapseVal.textContent = n === 0 ? 'Stay Open' : `${n}s`;
  }

  applyTheme(settings.theme);
  applyAvatarAppearance(settings.avatarStyle, settings.avatarSize);
  applyPanelOpacity(settings.panelOpacity ?? 96);
  applyCollapseLabel(settings.mediaAutoCollapseSec ?? 8);
  renderMetrics();

  // ==================== VIEW SWITCHING ====================
  async function setView(mode) {
    if (testingMic && mode !== 'wizard') stopMicTest();
    currentView = mode;
    document.body.dataset.view = mode;

    orbStage.classList.toggle('hidden', mode !== 'orb');
    mediaCard.classList.toggle('hidden', mode !== 'media');
    historyPanel.classList.toggle('hidden', mode !== 'panel');
    wizardPanel.classList.toggle('hidden', mode !== 'wizard');

    if (mode === 'panel') {
      if (orbCanvas.parentElement !== miniOrbSlot) {
        miniOrbSlot.appendChild(orbCanvas);
      }
      requestAnimationFrame(() => {
        chatFeed.scrollTop = chatFeed.scrollHeight;
        setTimeout(() => {
          chatFeed.scrollTop = chatFeed.scrollHeight;
          chatInput.focus();
        }, 60);
      });
    } else if (orbCanvas.parentElement !== orbWrapper) {
      orbWrapper.insertBefore(orbCanvas, orbBadge);
    }

    await aura.setViewMode(mode);
  }

  function formatShortStatus(raw) {
    let s = String(raw || '').trim();
    s = s.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    if (/prepayment credits are depleted|quota|resource_exhausted/i.test(s)) {
      return 'Gemini credits depleted (check Chat)';
    }
    if (s.length > 78) {
      return `${s.slice(0, 75).trim()}…`;
    }
    return s;
  }

  function showStatus(msg, autoClearMs = 4000, { listening = false } = {}) {
    const shortMsg = formatShortStatus(msg);
    orbStatusPill.textContent = shortMsg;
    orbStatusPill.title = String(msg || '');
    orbStatusPill.classList.remove('hidden');
    orbStatusPill.classList.toggle('listening-live', Boolean(listening));
    panelSubtitle.textContent = shortMsg;
    clearTimeout(statusClearTimer);
    if (autoClearMs > 0) {
      statusClearTimer = setTimeout(() => {
        const autoOn =
          (settings.mode === 'gemini-live' && autoMicActive) ||
          (settings.mode !== 'gemini-live' && offlineAutoActive);
        const busyState = ['thinking', 'searching', 'painting', 'acting', 'looking', 'connecting', 'speaking'].includes(
          orb.state
        );
        if (!pttRecording && !autoOn && !busyState) {
          orbStatusPill.classList.add('hidden');
          orbStatusPill.classList.remove('listening-live');
        }
      }, autoClearMs);
    }
  }

  function refreshModeBadges() {
    const isOffline = settings.mode === 'offline-local';
    const isExternal = settings.mode === 'external-api';
    const isPtt = settings.voiceInputMode !== 'handsfree';
    const hk = formatHotkeyLabel(hotkeyInfo.shortcut || settings.pttHotkey);

    btnMode.textContent = isOffline ? 'Local' : isExternal ? 'External' : 'Online';
    btnPanelMode.textContent = isOffline
      ? 'Local Qwen ($0)'
      : isExternal
        ? `External (${(settings.externalModel || 'API').split('/').pop().slice(0, 14)})`
        : 'Online Gemini';

    orbBadge.textContent = isPtt ? 'PTT' : 'AUTO';
    orbBadge.title = isPtt
      ? `Push-to-Talk active (Hold ${hk}). Click to switch to Hands-Free AUTO.`
      : 'Hands-Free AUTO active. Click to switch to Push-to-Talk (PTT).';

    btnPttToggle.textContent = isPtt ? `PTT (${hk})` : 'AUTO Hands-Free';

    if (chatEmptyHint) {
      const engine = isOffline
        ? 'Local Qwen4 ($0)'
        : isExternal
          ? `External (${settings.externalModel || 'OpenRouter/OpenAI'})`
          : 'Online Gemini Live';
      chatEmptyHint.innerHTML = isPtt
        ? `<strong>Mr. Handy (${engine})</strong> • Hold <strong>${hk}</strong> from any app to speak; release to send. Press <strong>Esc</strong> to silence.`
        : `<strong>Mr. Handy (${engine})</strong> • Hands-Free <strong>AUTO</strong> mode active. Click <strong>Start Auto</strong> to converse freely.`;
    }

    btnMic.classList.remove('active', 'recording');
    btnPanelMic.classList.remove('active', 'recording');

    if (isPtt) {
      if (pttRecording) {
        btnMic.classList.add('recording');
        btnPanelMic.classList.add('recording');
        btnPanelMic.textContent = '● Talking…';
      } else {
        btnPanelMic.textContent = isOffline ? 'Hold PTT (Local)' : 'Hold PTT';
      }
      if (!pttRecording) orb.setState(isOffline ? 'offline' : 'idle');
    } else {
      const activeAuto = settings.mode !== 'gemini-live' ? offlineAutoActive : autoMicActive;
      if (activeAuto) {
        btnMic.classList.add('recording');
        btnPanelMic.classList.add('recording');
        btnPanelMic.textContent = '● Auto ON';
      } else {
        btnPanelMic.textContent = 'Start Auto';
        if (!audio.isSpeakingOutput() && orb.state !== 'speaking' && orb.state !== 'thinking') {
          orb.setState(isOffline ? 'offline' : 'idle');
        }
      }
    }
  }

  // ==================== DRAG, TAP-TO-SILENCE, MINI-ORB COLLAPSE & RESIZE ====================
  function attachWindowDrag(el, { onClick } = {}) {
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;

    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button, input, select, textarea')) return;
      dragging = true;
      moved = false;
      lastX = e.screenX;
      lastY = e.screenY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.screenX - lastX;
      const dy = e.screenY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
      if (moved) {
        aura.moveWindowBy(dx, dy);
        lastX = e.screenX;
        lastY = e.screenY;
      }
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      if (!moved && typeof onClick === 'function') onClick();
    });
  }

  const EMOTE_QUIPS = {
    spin: 'Wheee! Thrusters calibrated, sir!',
    bow: 'At your service, sir! *tips hat*',
    wave: 'Cheerio! Ready when you are!',
  };

  function playFunButlerEmote({ withChime = true, showQuip = true } = {}) {
    const kind = orb.triggerFunEmote();
    if (withChime) audio.playCue('start');
    if (showQuip) showStatus(EMOTE_QUIPS[kind] || 'At your service!', 2600);
    return kind;
  }

  function setSpeakingButtons(speaking) {
    const active = Boolean(speaking);
    btnStopSpeech.classList.toggle('hidden', !active);
    btnStopSpeech.classList.toggle('speaking-now', active);
    btnPanelStopSpeech.classList.toggle('hidden', !active);
    btnPanelStopSpeech.classList.toggle('speaking-now', active);
  }

  function stopSpeechNow() {
    audio.interrupt();
    aura.liveMuteTurn();
    setSpeakingButtons(false);
    orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
    showStatus('Speech stopped', 2000);
  }

  btnStopSpeech.addEventListener('click', (e) => {
    e.stopPropagation();
    stopSpeechNow();
  });
  btnPanelStopSpeech.addEventListener('click', (e) => {
    e.stopPropagation();
    stopSpeechNow();
  });

  // Left-clicking Mr. Handy ALWAYS opens Chat History (even while speaking!)
  attachWindowDrag(orbWrapper, {
    onClick: () => {
      orb.triggerFunEmote();
      void setView('panel');
    },
  });

  // Right-click Mr. Handy anywhere to trigger one of 3 fun interactive butler animations right in place!
  orbWrapper.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    playFunButlerEmote({ withChime: true, showQuip: true });
  });

  document.querySelectorAll('.drag-handle').forEach((handle) => attachWindowDrag(handle));

  // Press Escape anytime while focused to stop speech OR sleep an active wake-word session
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || recordingHotkey) return;
    if (audio.isSpeakingOutput() || orb.state === 'speaking') {
      stopSpeechNow();
    } else if (wakeSessionActive || offlineAutoActive) {
      void sleepWakeSession();
    }
  });

  miniOrbSlot.addEventListener('mousedown', (e) => e.stopPropagation());
  miniOrbSlot.addEventListener('click', (e) => {
    e.stopPropagation();
    orb.triggerFunEmote();
    void setView('orb');
  });
  miniOrbSlot.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    playFunButlerEmote({ withChime: true, showQuip: true });
  });

  document.querySelectorAll('[data-resize]').forEach((handle) => {
    let resizing = false;
    let lastX = 0;
    let lastY = 0;
    const dir = handle.dataset.resize;

    handle.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      resizing = true;
      lastX = e.screenX;
      lastY = e.screenY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!resizing) return;
      const dx = e.screenX - lastX;
      const dy = e.screenY - lastY;
      lastX = e.screenX;
      lastY = e.screenY;
      const dw = dir === 'e' || dir === 'se' ? dx : 0;
      const dh = dir === 's' || dir === 'se' ? dy : 0;
      if (dw !== 0 || dh !== 0) aura.resizeWindowBy(dw, dh);
    });

    window.addEventListener('mouseup', () => {
      if (!resizing) return;
      resizing = false;
      aura.commitWindowSize();
    });
  });

  orbBadge.addEventListener('mousedown', (e) => e.stopPropagation());
  orbBadge.addEventListener('click', (e) => {
    e.stopPropagation();
    void toggleVoiceInputMode();
  });

  // ==================== CHAT & PERSISTENT HISTORY ====================
  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInlineMarkdown(escapedLine) {
    return escapedLine
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  }

  /**
   * Lightweight, XSS-safe Markdown renderer for chat bubbles (headings, bold/italic, code, lists, & tables)
   */
  function renderLightMarkdown(rawText) {
    const clean = String(rawText || '')
      .replace(/<\/?[A-Z][A-Z0-9_]{1,18}>/g, '')
      .replace(/<ctrl\d+>/gi, '');
    const lines = clean.replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      if (/^```/.test(line.trim())) {
        const codeLines = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) {
          codeLines.push(escapeHtml(lines[i]));
          i++;
        }
        i++; // skip closing ```
        out.push(`<pre class="md-pre"><code>${codeLines.join('\n')}</code></pre>`);
        continue;
      }

      // Markdown table (header row + separator row like | :--- | --- |)
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
      ) {
        const parseRow = (row) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => formatInlineMarkdown(escapeHtml(c.trim())));
        const headers = parseRow(line);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          bodyRows.push(parseRow(lines[i]));
          i++;
        }
        const ths = headers.map((h) => `<th>${h}</th>`).join('');
        const trs = bodyRows
          .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
          .join('');
        out.push(`<div class="md-table-wrap"><table class="md-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
        continue;
      }

      // Headings (# / ## / ###)
      const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        const lvl = hMatch[1].length;
        out.push(`<div class="md-h md-h${lvl}">${formatInlineMarkdown(escapeHtml(hMatch[2]))}</div>`);
        i++;
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(`<li>${formatInlineMarkdown(escapeHtml(lines[i].replace(/^\s*[-*•]\s+/, '')))}</li>`);
          i++;
        }
        out.push(`<ul class="md-list">${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${formatInlineMarkdown(escapeHtml(lines[i].replace(/^\s*\d+\.\s+/, '')))}</li>`);
          i++;
        }
        out.push(`<ol class="md-list">${items.join('')}</ol>`);
        continue;
      }

      // Empty line
      if (!line.trim()) {
        out.push('<div class="md-gap"></div>');
        i++;
        continue;
      }

      out.push(`<p class="md-p">${formatInlineMarkdown(escapeHtml(line))}</p>`);
      i++;
    }

    return out.join('');
  }

  function appendChat(
    { role = 'assistant', text = '', source = '', imageDataUrl, links, visualPayload, memorySuggestionId },
    { skipPersist = false } = {}
  ) {
    const empty = chatFeed.querySelector('.empty-hint');
    if (empty) empty.remove();

    chatHistory.push({ role: role === 'user' ? 'user' : 'assistant', text });
    if (!skipPersist && settings.saveChatHistory) {
      // Persist compact HTML visual cards (skip huge base64 images) so users can re-open cards even after restart
      const persistedVisual =
        visualPayload && visualPayload.kind === 'html' && visualPayload.html
          ? {
              kind: 'html',
              title: visualPayload.title,
              caption: visualPayload.caption,
              html: String(visualPayload.html).slice(0, 16000),
            }
          : undefined;
      persistedLog.push({
        role,
        text,
        source,
        links,
        visualPayload: persistedVisual,
        timestamp: Date.now(),
      });
      void aura.saveHistory(persistedLog.slice(-80));
    }

    const el = document.createElement('div');
    el.className = `msg ${role}`;

    if (source) {
      const meta = document.createElement('div');
      meta.className = 'msg-meta';
      meta.textContent = source;
      el.appendChild(meta);
    }

    const body = document.createElement('div');
    body.className = 'msg-body';
    if (role === 'assistant') {
      body.innerHTML = renderLightMarkdown(text);
    } else {
      body.textContent = text;
    }
    el.appendChild(body);

    if (Array.isArray(links) && links.length) {
      const linkWrap = document.createElement('div');
      linkWrap.className = 'msg-links';
      for (const l of links) {
        const b = document.createElement('button');
        b.className = 'source-link';
        b.textContent = `↗ ${l.title || l.url}`;
        b.title = l.url;
        b.addEventListener('click', () => void aura.openExternal(l.url));
        linkWrap.appendChild(b);
      }
      el.appendChild(linkWrap);
    }

    if (visualPayload && (visualPayload.html || visualPayload.src)) {
      const cardBtnWrap = document.createElement('div');
      cardBtnWrap.className = 'msg-links';
      const openBtn = document.createElement('button');
      openBtn.className = 'source-link';
      openBtn.textContent = `✨ Open "${visualPayload.title || 'Card'}"`;
      openBtn.title = 'Click to re-open this pop-up card';
      openBtn.addEventListener('click', () =>
        void showVisualPopCard({
          ...visualPayload,
          durationSec: 0, // Re-opened cards stay open until you close them!
        })
      );
      cardBtnWrap.appendChild(openBtn);
      el.appendChild(cardBtnWrap);
    }

    if (memorySuggestionId) {
      const memWrap = document.createElement('div');
      memWrap.className = 'msg-links';

      const btnKeep = document.createElement('button');
      btnKeep.className = 'source-link';
      btnKeep.textContent = '✓ Keep Memory';
      btnKeep.addEventListener('click', async () => {
        await aura.approveMemory(memorySuggestionId);
        memWrap.innerHTML = '<span style="font-size:11px;color:#6ee7b7">✓ Saved to persistent memory</span>';
        void refreshMemoryList();
      });

      const btnDismiss = document.createElement('button');
      btnDismiss.className = 'source-link';
      btnDismiss.textContent = '✕ Dismiss';
      btnDismiss.addEventListener('click', async () => {
        await aura.removeMemory(memorySuggestionId);
        memWrap.innerHTML = '<span style="font-size:11px;opacity:.7">Dismissed</span>';
        void refreshMemoryList();
      });

      memWrap.appendChild(btnKeep);
      memWrap.appendChild(btnDismiss);
      el.appendChild(memWrap);
    }

    if (imageDataUrl) {
      const img = document.createElement('img');
      img.className = 'msg-thumb';
      img.src = imageDataUrl;
      img.addEventListener('click', () =>
        showVisualPopCard({
          kind: 'image',
          title: source || 'Visual',
          caption: text,
          src: imageDataUrl,
          durationSec: settings.mediaAutoCollapseSec,
        })
      );
      el.appendChild(img);
      addVisualToGallery({ kind: 'image', title: source || 'Visual', src: imageDataUrl, caption: text });
    }

    chatFeed.appendChild(el);
    chatFeed.scrollTop = chatFeed.scrollHeight;
  }

  btnPanelClear.addEventListener('click', async () => {
    chatHistory.length = 0;
    persistedLog.length = 0;
    await aura.clearHistory();
    chatFeed.innerHTML =
      '<div class="empty-hint" id="chat-empty-hint">Chat history cleared. Ready at your service!</div>';
    showStatus('History cleared', 2200);
  });

  // Restore saved local history on boot
  if (settings.saveChatHistory) {
    const saved = await aura.loadHistory();
    if (Array.isArray(saved) && saved.length) {
      for (const item of saved) {
        persistedLog.push(item);
        appendChat(item, { skipPersist: true });
      }
    }
  }

  function addVisualToGallery(item) {
    if (!item.src && !item.html) return;
    visualsHistory.unshift(item);
    visualsCount.textContent = String(visualsHistory.length);

    const empty = visualsGrid.querySelector('.empty-hint');
    if (empty) empty.remove();

    const tile = document.createElement('div');
    tile.className = 'visual-tile';
    if (item.kind === 'image' && item.src) {
      const img = document.createElement('img');
      img.src = item.src;
      tile.appendChild(img);
    } else {
      const box = document.createElement('div');
      box.style.padding = '26px 10px';
      box.style.textAlign = 'center';
      box.style.fontSize = '24px';
      box.textContent = item.kind === 'video' ? '🎬' : '✨';
      tile.appendChild(box);
    }
    const cap = document.createElement('div');
    cap.className = 'visual-tile-cap';
    cap.textContent = item.title || 'Visual';
    tile.appendChild(cap);
    tile.addEventListener('click', () => showVisualPopCard({ ...item, durationSec: settings.mediaAutoCollapseSec }));
    visualsGrid.prepend(tile);
  }

  // ==================== AUTO-EXPAND VISUAL POP-CARD ====================
  function stopMediaTimer() {
    if (mediaTimer) {
      clearInterval(mediaTimer);
      mediaTimer = null;
    }
  }

  function updateMediaPinButton() {
    if (mediaPinned) {
      btnMediaPin.classList.add('pinned');
      btnMediaPin.textContent = '📌 Pinned';
      btnMediaPin.title = 'Auto-close stopped — click to resume countdown';
    } else {
      btnMediaPin.classList.remove('pinned');
      const secLeft = Math.max(1, Math.ceil(mediaRemainingMs / 1000));
      btnMediaPin.textContent = mediaTotalMs > 0 ? `Keep Open (${secLeft}s)` : 'Keep Open';
      btnMediaPin.title = 'Stop auto-close countdown and keep card open';
    }
  }

  async function showVisualPopCard(payload) {
    stopMediaTimer();
    mediaPinned = false;
    currentVisualPayload = payload;
    btnMediaCopy.textContent = '📋 Copy';

    currentMediaFilePath = payload.filePath || '';
    btnMediaFolder.classList.toggle('hidden', !currentMediaFilePath);

    mediaTitle.textContent = payload.title || 'Visual';
    mediaCaption.textContent = payload.caption || '';
    mediaCaption.classList.toggle('hidden', !payload.caption);
    mediaBody.innerHTML = '';
    mediaBody.classList.toggle('is-rich-text', Boolean(payload.html));

    if (payload.kind === 'image' && payload.src) {
      const img = document.createElement('img');
      img.src = payload.src;
      mediaBody.appendChild(img);
      addVisualToGallery(payload);
    } else if (payload.kind === 'video' && payload.src) {
      const vid = document.createElement('video');
      vid.src = payload.src;
      vid.controls = true;
      vid.autoplay = true;
      vid.playsInline = true;
      mediaBody.appendChild(vid);
      addVisualToGallery(payload);
    } else if (payload.html) {
      const wrap = document.createElement('div');
      wrap.style.width = '100%';
      wrap.style.textAlign = 'left';
      wrap.innerHTML = payload.html;
      mediaBody.appendChild(wrap);
      addVisualToGallery(payload);
    }

    await setView('media');

    const sec =
      typeof payload.durationSec === 'number'
        ? payload.durationSec
        : Number(settings.mediaAutoCollapseSec ?? 8);

    if (sec <= 0) {
      mediaTotalMs = 0;
      mediaRemainingMs = 0;
      mediaPinned = true;
      updateMediaPinButton();
      mediaProgress.style.width = '100%';
      return;
    }

    mediaTotalMs = Math.max(3, sec) * 1000;
    mediaRemainingMs = mediaTotalMs;
    mediaProgress.style.width = '100%';
    updateMediaPinButton();

    mediaTimer = setInterval(() => {
      if (mediaPinned || mediaHovered) return;
      mediaRemainingMs -= 100;
      const pct = Math.max(0, (mediaRemainingMs / mediaTotalMs) * 100);
      mediaProgress.style.width = `${pct}%`;
      updateMediaPinButton();
      if (mediaRemainingMs <= 0) {
        stopMediaTimer();
        if (currentView === 'media') void setView('orb');
      }
    }, 100);
  }

  mediaCard.addEventListener('mouseenter', () => (mediaHovered = true));
  mediaCard.addEventListener('mouseleave', () => (mediaHovered = false));
  btnMediaCopy.addEventListener('click', async () => {
    const selected = window.getSelection?.()?.toString()?.trim();
    const bodyText = (mediaBody.innerText || '').trim();
    const capText = (mediaCaption.innerText || '').trim();
    const toCopy = selected || [mediaTitle.textContent, bodyText, capText].filter(Boolean).join('\n\n');
    if (!toCopy) return;
    try {
      await navigator.clipboard.writeText(toCopy);
      btnMediaCopy.textContent = '✓ Copied!';
      setTimeout(() => {
        btnMediaCopy.textContent = '📋 Copy';
      }, 1800);
    } catch {
      btnMediaCopy.textContent = 'Copy failed';
      setTimeout(() => {
        btnMediaCopy.textContent = '📋 Copy';
      }, 1800);
    }
  });
  btnMediaFolder.addEventListener('click', () => {
    if (currentMediaFilePath) void aura.showInFolder(currentMediaFilePath);
  });
  btnMediaWarroom.addEventListener('click', async () => {
    if (!currentVisualPayload) return;
    const isImg = currentVisualPayload.kind === 'image' && currentVisualPayload.src;
    await aura.warRoomPin({
      kind: isImg ? 'image' : currentVisualPayload.html ? 'html' : 'note',
      title: currentVisualPayload.title || 'Pinned Card',
      content: isImg
        ? currentVisualPayload.src
        : currentVisualPayload.html || currentVisualPayload.caption || '',
    });
    showStatus('Pinned to The Workshop!', 2600);
  });
  btnPanelWarroom.addEventListener('click', () => void aura.warRoomOpen());
  btnMediaPin.addEventListener('click', () => {
    mediaPinned = !mediaPinned;
    if (!mediaPinned && mediaRemainingMs <= 0) {
      const sec = Math.max(3, Number(settings.mediaAutoCollapseSec || 8));
      mediaTotalMs = sec * 1000;
      mediaRemainingMs = mediaTotalMs;
      if (!mediaTimer) {
        mediaTimer = setInterval(() => {
          if (mediaPinned || mediaHovered) return;
          mediaRemainingMs -= 100;
          const pct = Math.max(0, (mediaRemainingMs / mediaTotalMs) * 100);
          mediaProgress.style.width = `${pct}%`;
          updateMediaPinButton();
          if (mediaRemainingMs <= 0) {
            stopMediaTimer();
            if (currentView === 'media') void setView('orb');
          }
        }, 100);
      }
    }
    updateMediaPinButton();
  });
  btnMediaExpand.addEventListener('click', () => {
    stopMediaTimer();
    void setView('panel');
  });
  btnMediaClose.addEventListener('click', () => {
    stopMediaTimer();
    void setView('orb');
  });

  function clearWakeAutoSleep() {
    if (wakeAutoSleepTimer) {
      clearTimeout(wakeAutoSleepTimer);
      wakeAutoSleepTimer = null;
    }
  }

  function scheduleWakeAutoSleep(delayMs = 9000) {
    clearWakeAutoSleep();
    if (!wakeSessionActive) return;
    wakeAutoSleepTimer = setTimeout(() => {
      wakeAutoSleepTimer = null;
      if (!wakeSessionActive) return;
      if (audio.isSpeakingOutput() || ['thinking', 'searching', 'painting', 'acting', 'speaking'].includes(orb.state)) {
        scheduleWakeAutoSleep(6000);
        return;
      }
      void sleepWakeSession();
    }, delayMs);
  }

  // ==================== OFFLINE WAV-BUFFER STT HANDLER ====================
  async function handleOfflineAudioCaptured(base64Pcm16k) {
    clearWakeAutoSleep();
    if (!base64Pcm16k) {
      orb.setState(offlineAutoActive ? 'listening' : 'offline');
      showStatus('Too short — hold key while speaking', 2800);
      return;
    }

    audio.setOfflinePaused(true);
    orb.setState('thinking');
    showStatus('Transcribing locally…', 0);

    try {
      const res = await aura.offlineTranscribePcm(base64Pcm16k);
      if (!res.ok) {
        showStatus(`STT error: ${res.error || 'unknown'}`, 4500);
        appendChat({ role: 'system', text: `Local STT error: ${res.error || 'unknown'}`, source: 'Speech Recognition' });
        orb.setState(offlineAutoActive ? 'listening' : 'offline');
        audio.setOfflinePaused(false);
        return;
      }
      if (!res.text) {
        showStatus('Didn’t catch words — try speaking closer to mic', 3500);
        orb.setState(offlineAutoActive ? 'listening' : 'offline');
        audio.setOfflinePaused(false);
        return;
      }
      const heardClean = res.text.trim();
      const heardSnippet = heardClean.length > 54 ? `…${heardClean.slice(-53)}` : heardClean;
      showStatus(`Heard: "${heardSnippet}"`, 2500);
      await handleUserPrompt(res.text, { forceLocal: settings.mode === 'offline-local' });
    } finally {
      audio.setOfflinePaused(false);
      if (offlineAutoActive && settings.mode !== 'gemini-live') {
        orb.setState('listening');
        showStatus(
          settings.mode === 'external-api' ? '● EXTERNAL AUTO LISTENING' : '● LOCAL AUTO LISTENING',
          0,
          { listening: true }
        );
        if (wakeSessionActive) {
          scheduleWakeAutoSleep(9000);
        }
      }
    }
  }

  // ==================== VOICE ENGINE: UNIFIED ONLINE + LOCAL PTT & AUTO ====================
  async function ensureGeminiLiveConnected() {
    if (liveConnected) return true;
    if (connectingPromise) return connectingPromise;

    if (!settings.hasGeminiApiKey) {
      pttDesired = false;
      pttRecording = false;
      audio.setPttGate(false);
      orb.setState('idle');
      refreshModeBadges();
      showStatus('No Gemini API key yet — click ⚙ or switch to Local', 5500);
      return false;
    }

    connectingPromise = (async () => {
      try {
        if (!pttRecording) {
          orb.setState('connecting');
          showStatus('Connecting Mr. Handy…', 0);
          audio.setOfflineMode(false);
          audio.setPttMode(settings.voiceInputMode !== 'handsfree');
        }
        await aura.liveConnect();
        await audio.startMic();
        liveConnected = true;

        const isPtt = settings.voiceInputMode !== 'handsfree';
        if (!isPtt) autoMicActive = true;
        if (pendingLiveActivityStart) {
          pendingLiveActivityStart = false;
          if (isPtt) aura.liveActivityStart();
        }
        if (pendingLiveChunks.length) {
          const chunks = pendingLiveChunks;
          pendingLiveChunks = [];
          for (const c of chunks) aura.liveSendAudio(c);
        }
        if (pendingLiveSendEnd) {
          pendingLiveSendEnd = false;
          aura.liveSendAudio(TRAILING_SILENCE_B64);
          if (isPtt) aura.liveActivityEnd();
          else aura.liveSendAudioEnd();
        }

        refreshModeBadges();
        return true;
      } catch (err) {
        liveConnected = false;
        pendingLiveActivityStart = false;
        pendingLiveChunks = [];
        pendingLiveSendEnd = false;
        audio.stopMic();
        const msg = String(err?.message || err);
        const isCreditOrQuota =
          /prepayment credits are depleted|quota|resource_exhausted|code 1011|billing|429/i.test(msg);

        // Automatic Credit-Depleted Failover: Gemini Live -> External (OpenRouter) or Local Qwen4!
        if (isCreditOrQuota && settings.mode === 'gemini-live') {
          const canFailoverExternal = Boolean(
            settings.hasExternalApiKey && settings.externalProvider && settings.externalProvider !== 'none'
          );
          const nextMode = canFailoverExternal ? 'external-api' : 'offline-local';
          settings = await aura.updateSettings({ mode: nextMode });
          refreshModeBadges();
          const label = canFailoverExternal
            ? `External (${settings.externalFastModel || settings.externalModel || 'OpenRouter'})`
            : 'Local Qwen4 ($0)';
          appendChat({
            role: 'system',
            text: `Gemini AI Studio credits are depleted — automatically switched to ${label}. (Full error: ${msg})`,
            source: 'Auto Failover',
          });
          orb.setState(canFailoverExternal ? 'idle' : 'offline');
          showStatus(
            canFailoverExternal ? 'Gemini out of credits → OpenRouter ✓' : 'Gemini out of credits → Local ($0) ✓',
            4500
          );
          return 'failover';
        }

        orb.setState('error');
        showStatus(msg, 6000);
        appendChat({ role: 'system', text: msg, source: 'Connection' });
        return false;
      } finally {
        connectingPromise = null;
      }
    })();

    return connectingPromise;
  }

  async function sleepWakeSession() {
    clearWakeAutoSleep();
    const restoreMode = wakePriorVoiceMode;
    wakeSessionActive = false;
    wakePriorVoiceMode = null;
    autoMicActive = false;
    offlineAutoActive = false;
    audio.playCue('stop');
    audio.stopMic();
    if (!audio.isSpeakingOutput() && orb.state !== 'speaking') {
      await disconnectAllVoice();
    } else {
      refreshModeBadges();
    }
    if (restoreMode && restoreMode !== settings.voiceInputMode) {
      settings = await aura.updateSettings({ voiceInputMode: restoreMode });
      audio.setPttMode(restoreMode !== 'handsfree');
      refreshModeBadges();
    }
    if (!audio.isSpeakingOutput()) {
      aura.wakeSetPaused(false);
    }
    showStatus(
      audio.isSpeakingOutput() ? 'Mic off (finishing reply…)' : 'Listening off • Say "Hey Handy" anytime',
      3200
    );
  }

  async function disconnectAllVoice() {
    liveConnected = false;
    autoMicActive = false;
    offlineAutoActive = false;
    wakeSessionActive = false;
    pttDesired = false;
    pttRecording = false;
    pendingLiveActivityStart = false;
    pendingLiveChunks = [];
    pendingLiveSendEnd = false;
    audio.setPttGate(false);
    audio.stopMic();
    audio.interrupt();
    await aura.liveDisconnect();
    stopContinuousEye();
    orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
    refreshModeBadges();
    aura.wakeSetPaused(false);
    showStatus('Mic off', 2200);
  }

  async function startPttHold() {
    pttDesired = true;
    audio.interrupt();
    audio.setPttMode(true);

    if (settings.mode !== 'gemini-live') {
      audio.setOfflineMode(true);
      audio.setOfflinePaused(false);
      try {
        await audio.startMic();
      } catch (err) {
        pttDesired = false;
        showStatus(`Mic error: ${err?.message || err}`, 5000);
        return;
      }
      if (!pttDesired) return;
      pttRecording = true;
      audio.playCue('start');
      audio.setPttGate(true);
      orb.setState('listening');
      refreshModeBadges();
      showStatus(
        settings.mode === 'external-api'
          ? '● LISTENING EXTERNAL (release to send)'
          : '● LISTENING LOCAL (release to send)',
        0,
        { listening: true }
      );
      return;
    }

    // Online Gemini Live PTT: verify key exists before opening mic
    if (!settings.hasGeminiApiKey) {
      pttDesired = false;
      pttRecording = false;
      orb.setState('idle');
      refreshModeBadges();
      showStatus('No Gemini API key yet — click ⚙ or switch to Local', 5500);
      return;
    }

    audio.setOfflineMode(false);
    pendingLiveActivityStart = false;
    pendingLiveChunks = [];
    pendingLiveSendEnd = false;

    try {
      await audio.startMic();
    } catch (err) {
      pttDesired = false;
      showStatus(`Mic error: ${err?.message || err}`, 5000);
      return;
    }
    if (!pttDesired) return;

    // Tell Gemini Live explicitly that the user started holding PTT (disables premature server cutoffs)
    if (liveConnected) {
      aura.liveActivityStart();
    } else {
      pendingLiveActivityStart = true;
    }

    pttRecording = true;
    audio.playCue('start');
    audio.setPttGate(true);
    orb.setState('listening');
    refreshModeBadges();
    showStatus('● LISTENING (release to send)', 0, { listening: true });

    if (!liveConnected) {
      void ensureGeminiLiveConnected();
    }
  }

  function stopPttHold() {
    pttDesired = false;
    if (!pttRecording) return;
    pttRecording = false;
    audio.playCue('stop');
    audio.setPttGate(false);
    orb.setState('thinking');
    refreshModeBadges();
    showStatus(settings.mode === 'offline-local' ? 'Transcribing…' : 'Sent • Thinking…', 4500);
  }

  async function toggleAutoHandsFree() {
    if (settings.mode !== 'gemini-live') {
      if (offlineAutoActive) {
        audio.playCue('stop');
        offlineAutoActive = false;
        wakeSessionActive = false;
        audio.stopMic();
        const stillSpeaking = audio.isSpeakingOutput() || orb.state === 'speaking';
        if (!stillSpeaking) {
          orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
          aura.wakeSetPaused(false);
        }
        refreshModeBadges();
        showStatus(settings.mode === 'external-api' ? 'External Auto OFF' : 'Local Auto OFF', 2500);
      } else {
        audio.setOfflineMode(true);
        audio.setPttMode(false);
        audio.setOfflinePaused(false);
        await audio.startMic();
        offlineAutoActive = true;
        aura.wakeSetPaused(true);
        audio.playCue('start');
        orb.setState('listening');
        refreshModeBadges();
        showStatus(
          settings.mode === 'external-api' ? '● EXTERNAL AUTO LISTENING' : '● LOCAL AUTO LISTENING',
          0,
          { listening: true }
        );
      }
      return;
    }

    if (autoMicActive) {
      // Stop microphone input cleanly WITHOUT interrupting Mr. Handy's speech or killing the live session!
      autoMicActive = false;
      audio.playCue('stop');
      audio.stopMic();
      const stillSpeaking = audio.isSpeakingOutput() || orb.state === 'speaking' || orb.state === 'thinking';
      if (!stillSpeaking) {
        orb.setState('idle');
        aura.wakeSetPaused(false);
      }
      refreshModeBadges();
      showStatus(stillSpeaking ? 'Mic muted (finishing reply…)' : 'Mic off', 2500);
    } else {
      audio.setOfflineMode(false);
      audio.setPttMode(false);
      if (liveConnected) {
        try {
          await audio.startMic();
          autoMicActive = true;
          audio.playCue('start');
          if (!audio.isSpeakingOutput() && orb.state !== 'speaking') {
            orb.setState('listening');
          }
          refreshModeBadges();
          aura.wakeSetPaused(true);
          showStatus('● AUTO LISTENING', 0, { listening: true });
        } catch (err) {
          showStatus(`Mic error: ${err?.message || err}`, 5000);
        }
      } else {
        const ok = await ensureGeminiLiveConnected();
        if (ok === 'failover') {
          // Immediately continue opening the mic in the failed-over mode (OpenRouter or Local)!
          await toggleAutoHandsFree();
        } else if (ok) {
          autoMicActive = true;
          audio.playCue('start');
          orb.setState('listening');
          refreshModeBadges();
          aura.wakeSetPaused(true);
          showStatus('● AUTO LISTENING', 0, { listening: true });
        }
      }
    }
  }

  function wireMicButton(btn) {
    let heldByMouse = false;

    btn.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      // If woken by "Hey Handy" or Local Auto is active, clicking Mic turns listening OFF cleanly!
      if (wakeSessionActive || offlineAutoActive) {
        return;
      }
      if (settings.voiceInputMode === 'ptt') {
        heldByMouse = true;
        void startPttHold();
      }
    });

    window.addEventListener('mouseup', () => {
      if (!heldByMouse) return;
      heldByMouse = false;
      if (settings.voiceInputMode === 'ptt') stopPttHold();
    });

    btn.addEventListener('click', () => {
      if (wakeSessionActive) {
        void sleepWakeSession();
        return;
      }
      if (offlineAutoActive || settings.voiceInputMode === 'handsfree') {
        void toggleAutoHandsFree();
      }
    });
  }

  wireMicButton(btnMic);
  wireMicButton(btnPanelMic);

  aura.onPttDown(() => {
    if (recordingHotkey) return;
    if (settings.voiceInputMode === 'ptt') void startPttHold();
    else void toggleAutoHandsFree();
  });

  aura.onPttUp(() => {
    if (recordingHotkey) return;
    if (settings.voiceInputMode === 'ptt') stopPttHold();
  });

  function stopContinuousEye() {
    continuousEye = false;
    if (eyeTimer) {
      clearInterval(eyeTimer);
      eyeTimer = null;
    }
    btnEye.classList.remove('eye-on');
    btnPanelEye.classList.remove('active');
  }

  async function toggleContinuousEye() {
    if (continuousEye) {
      stopContinuousEye();
      showStatus('Live Eye OFF (auto-look still works)');
      return;
    }
    continuousEye = true;
    btnEye.classList.add('eye-on');
    btnPanelEye.classList.add('active');
    showStatus('Live Screen Vision ON');

    if (liveConnected && settings.mode === 'gemini-live') {
      await aura.liveSendScreenFrame();
      eyeTimer = setInterval(() => {
        if (liveConnected && continuousEye) void aura.liveSendScreenFrame();
      }, 1500);
    }
  }

  async function toggleMode() {
    const canUseExternal = Boolean(settings.hasExternalApiKey && settings.externalProvider !== 'none');
    const modes = canUseExternal
      ? ['gemini-live', 'external-api', 'offline-local']
      : ['gemini-live', 'offline-local'];
    const idx = modes.indexOf(settings.mode);
    const next = modes[(idx + 1) % modes.length];
    await disconnectAllVoice();
    settings = await aura.updateSettings({ mode: next });
    audio.setOfflineMode(next !== 'gemini-live');
    refreshModeBadges();
    showStatus(
      next === 'offline-local'
        ? 'Local Qwen4 ($0)'
        : next === 'external-api'
          ? `External (${settings.externalModel || 'API'})`
          : 'Online Gemini Live'
    );
  }

  async function toggleVoiceInputMode() {
    const next = settings.voiceInputMode === 'handsfree' ? 'ptt' : 'handsfree';
    // Disconnect active Live session so the next turn connects with matching manual-PTT vs AUTO VAD config
    if (liveConnected) {
      await disconnectAllVoice();
    }
    pttDesired = false;
    pttRecording = false;
    settings = await aura.updateSettings({ voiceInputMode: next });

    const hk = formatHotkeyLabel(hotkeyInfo.shortcut || settings.pttHotkey);
    if (next === 'ptt') {
      offlineAutoActive = false;
      audio.setPttMode(true);
      audio.setPttGate(false);
      orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
      refreshModeBadges();
      showStatus(`PTT Mode • Hold ${hk}`, 3500);
    } else {
      audio.setPttMode(false);
      refreshModeBadges();
      await toggleAutoHandsFree();
    }
  }

  btnEye.addEventListener('click', () => void toggleContinuousEye());
  btnPanelEye.addEventListener('click', () => void toggleContinuousEye());
  btnMode.addEventListener('click', () => void toggleMode());
  btnPanelMode.addEventListener('click', () => void toggleMode());
  btnPttToggle.addEventListener('click', () => void toggleVoiceInputMode());
  btnSettings.addEventListener('click', () => void openWizard('connections'));
  btnPanelSettings.addEventListener('click', () => void openWizard('connections'));
  btnPanelHelp.addEventListener('click', () => void openWizard('guide'));
  btnPanelCollapse.addEventListener('click', () => void setView('orb'));

  // ==================== SEND TEXT / DICTATED PROMPT ====================
  async function handleUserPrompt(text, { forceLocal = false, includeScreen = false } = {}) {
    const clean = text.trim();
    if (!clean) return;

    if (!forceLocal && settings.mode === 'gemini-live') {
      const ok = await ensureGeminiLiveConnected();
      if (!ok) return;
      if (ok === true) {
        try {
          if (includeScreen) {
            const shot = await aura.captureScreenPreview();
            appendChat({ role: 'system', text: `Shared ${shot.displayLabel}`, source: 'Screen Vision', imageDataUrl: shot.dataUrl });
          }
          await aura.liveSendText(clean);
          if (includeScreen) await aura.liveSendScreenFrame();
          return;
        } catch (err) {
          liveConnected = false;
          refreshModeBadges();
          const msg = String(err?.message || err);
          appendChat({ role: 'system', text: `Gemini Live error: ${msg}.`, source: 'Gemini Live' });
          showStatus('Gemini Live error — try again', 5000);
          return;
        }
      }
      // ok === 'failover' -> falls through seamlessly to external-api or offline-local below!
    }

    if (!forceLocal && settings.mode === 'external-api') {
      appendChat({ role: 'user', text: clean, source: 'Voice / Text' });
      orb.setState('thinking');
      showStatus(`External (${settings.externalModel || 'API'}) thinking…`, 0);
      try {
        const res = await aura.askExternal({
          prompt: clean,
          includeScreen: includeScreen || continuousEye,
          history: chatHistory.slice(0, -1).slice(-8),
        });
        appendChat({
          role: 'assistant',
          text: res.text,
          source: res.source,
          imageDataUrl: res.imageDataUrl,
          links: res.links,
        });
        orb.setState('speaking');
        setSpeakingButtons(true);
        showStatus(`Speaking (${res.source || 'External'})`, 0);
        await new Promise((resolve) => {
          audio.speakOffline(res.text, settings.offlineVoiceName, () => {
            setSpeakingButtons(false);
            orb.setState(offlineAutoActive ? 'listening' : 'idle');
            if (!offlineAutoActive) orbStatusPill.classList.add('hidden');
            resolve();
          });
        });
        // Auto-sleep mic immediately after starting music so song lyrics never feed back into the mic!
        if (
          (wakeSessionActive || offlineAutoActive) &&
          (res.source === 'Instant Music ($0)' || /\b(started playing|auto-playing now)\b/i.test(res.text || ''))
        ) {
          await sleepWakeSession();
        }
      } catch (err) {
        orb.setState('error');
        const msg = String(err?.message || err);
        aura.recordActivityLog({ level: 'error', category: 'error', source: 'External Provider', summary: msg });
        appendChat({ role: 'system', text: msg, source: 'External Provider Error' });
        showStatus(msg.slice(0, 65), 5500);
      }
      return;
    }

    appendChat({ role: 'user', text: clean, source: 'Local Voice / Text' });
    orb.setState('thinking');
    showStatus('Local Qwen4 thinking ($0)…', 0);

    try {
      const res = await aura.askOfflineLocal({
        prompt: clean,
        includeScreen: includeScreen || continuousEye,
        history: chatHistory.slice(0, -1).slice(-6),
      });
      appendChat({
        role: 'assistant',
        text: res.text,
        source: res.source,
        imageDataUrl: res.imageDataUrl,
        links: res.links,
      });
      orb.setState('speaking');
      setSpeakingButtons(true);
      showStatus('Speaking (Local Qwen4)', 0);
      await new Promise((resolve) => {
        audio.speakOffline(res.text, settings.offlineVoiceName, () => {
          setSpeakingButtons(false);
          orb.setState(offlineAutoActive ? 'listening' : 'offline');
          if (!offlineAutoActive) orbStatusPill.classList.add('hidden');
          resolve();
        });
      });
      if (
        (wakeSessionActive || offlineAutoActive) &&
        (res.source === 'Instant Music ($0)' || /\b(started playing|auto-playing now)\b/i.test(res.text || ''))
      ) {
        await sleepWakeSession();
      }
    } catch (err) {
      orb.setState('error');
      const msg = String(err?.message || err);
      aura.recordActivityLog({ level: 'error', category: 'error', source: 'LM Studio', summary: msg });
      appendChat({ role: 'system', text: `Local LM Studio error: ${msg}`, source: 'LM Studio' });
      showStatus('LM Studio server offline', 6000);
    }
  }

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = chatInput.value;
    chatInput.value = '';
    void handleUserPrompt(val);
  });

  // Quick chips
  document.getElementById('chip-look').addEventListener('click', async () => {
    orb.setState('looking');
    const shot = await aura.captureScreenPreview();
    await showVisualPopCard({
      kind: 'image',
      title: `${shot.displayLabel} Captured`,
      caption: 'Captured for Mr. Handy vision analysis',
      src: shot.dataUrl,
      durationSec: settings.mediaAutoCollapseSec,
    });
    if (liveConnected) {
      await aura.liveSendScreenFrame();
      await aura.liveSendText('Look at the screenshot I just shared and tell me what stands out.');
    }
  });

  document.getElementById('chip-annotate').addEventListener('click', async () => {
    const instruction = chatInput.value.trim();
    if (!instruction) {
      chatInput.placeholder = 'Type what to highlight on screen (e.g. "Settings button"), then click Highlight screen…';
      chatInput.focus();
      return;
    }
    chatInput.value = '';
    orb.setState('looking');
    showStatus('Scanning screen for glowing highlights…', 0);
    appendChat({ role: 'user', text: `Highlight on screen: ${instruction}`, source: 'Screen Co-Pilot' });
    try {
      const res = await aura.annotateScreenDirect(instruction);
      appendChat({
        role: 'assistant',
        text: `${res.summary} (${res.annotations.length} highlight${res.annotations.length === 1 ? '' : 's'} shown on ${res.displayLabel})`,
        source: `Screen Co-Pilot • ${res.modelUsed}`,
        imageDataUrl: res.screenshotDataUrl,
      });
      orb.setState('idle');
      showStatus(res.annotations.length ? 'Glowing highlight active (Esc×2 clears)' : 'Element not found on screen', 4500);
    } catch (err) {
      orb.setState('error');
      appendChat({ role: 'system', text: String(err?.message || err), source: 'Screen Co-Pilot Error' });
    }
  });

  btnStopPc.addEventListener('click', async () => {
    await aura.abortDesktopAgent();
    pcActiveBar.classList.add('hidden');
    orb.setState('idle');
    showStatus('PC control stopped', 3000);
  });

  // ==================== PERSISTENT BACKGROUND AGENTS TAB ====================
  function updateAgentMinutesVisibility() {
    const k = agentKind.value;
    agentMinutes.classList.toggle('hidden', k === 'research' || k === 'builder');
    if (k === 'reminder') {
      agentMinutes.value = agentMinutes.value || '10';
      agentMinutes.title = 'Delay in minutes before reminder fires';
    } else if (k === 'watcher') {
      agentMinutes.value = agentMinutes.value || '30';
      agentMinutes.title = 'Check interval in minutes';
    }
  }
  agentKind.addEventListener('change', updateAgentMinutesVisibility);
  updateAgentMinutesVisibility();

  function renderAgentsList(list) {
    const items = Array.isArray(list) ? list : [];
    const runningItems = items.filter((a) => a.status === 'running');
    const activeItems = items.filter((a) => a.status === 'running' || a.status === 'scheduled');
    agentsCount.textContent = String(activeItems.length || items.length);

    // Update orbiting mini-drone worker sprites around Mr. Handy & live thinking ticker!
    orb.setWorkerSprites(activeItems);
    if (orbTicker) {
      if (runningItems.length) {
        const first = runningItems[0];
        const tag = first.kind === 'builder' ? '🛠 Builder' : '⚙ Worker';
        orbTicker.textContent =
          runningItems.length > 1
            ? `${tag} (${runningItems.length} active): ${first.title}`
            : `${tag}: ${first.title}`;
        orbTicker.classList.remove('hidden');
      } else {
        orbTicker.classList.add('hidden');
      }
    }

    if (!items.length) {
      agentsList.innerHTML =
        '<div class="empty-hint">No background agents yet. Ask Mr. Handy by voice (<em>“Remind me in 10 minutes…”</em> or <em>“Every 30 minutes check…”</em>) or create one above!</div>';
      return;
    }

    agentsList.innerHTML = '';
    for (const a of items) {
      const card = document.createElement('div');
      card.className = 'agent-card';

      const head = document.createElement('div');
      head.className = 'agent-card-head';

      const title = document.createElement('div');
      title.className = 'agent-card-title';
      title.textContent = a.title || 'Background Agent';

      const badge = document.createElement('span');
      const statusMap = {
        running: ['badge pending', 'Running…'],
        scheduled: ['badge ok', a.kind === 'watcher' ? `Every ${a.intervalMinutes || 30}m` : 'Timer Armed'],
        completed: ['badge ok', 'Done ✓'],
        paused: ['badge warn', 'Paused'],
        error: ['badge warn', 'Error'],
      };
      const [cls, txt] = statusMap[a.status] || ['badge pending', a.status];
      badge.className = cls;
      badge.textContent = txt;

      head.appendChild(title);
      head.appendChild(badge);
      card.appendChild(head);

      const meta = document.createElement('div');
      meta.className = 'agent-card-meta';
      const parts = [a.kind.toUpperCase()];
      if (a.modelUsed) parts.push(`Model: ${a.modelUsed}`);
      else if (a.useLocalQwen) parts.push('Model: Local Qwen4 ($0)');
      if (a.runCount) parts.push(`Runs: ${a.runCount}`);
      if (a.nextRunAt && a.status === 'scheduled') {
        const mins = Math.max(1, Math.round((a.nextRunAt - Date.now()) / 60000));
        parts.push(`Next in ~${mins}m`);
      }
      meta.textContent = parts.join(' • ');
      card.appendChild(meta);

      if (a.lastSummary || a.lastError) {
        const sum = document.createElement('div');
        sum.className = 'agent-card-summary';
        if (a.lastError) {
          sum.textContent = `Error: ${a.lastError}`;
        } else {
          sum.innerHTML = renderLightMarkdown(a.lastSummary);
        }
        card.appendChild(sum);
      }

      const actions = document.createElement('div');
      actions.className = 'agent-card-actions';

      const btnRun = document.createElement('button');
      btnRun.className = 'btn-ghost tiny';
      btnRun.textContent = '▶ Run Now';
      btnRun.addEventListener('click', () => void aura.runAgentNow(a.id));

      actions.appendChild(btnRun);

      if (a.status === 'completed' || a.status === 'error') {
        const btnSmarter = document.createElement('button');
        btnSmarter.className = 'btn-ghost tiny';
        btnSmarter.textContent = '⚡ Retry Smarter';
        btnSmarter.title = 'Re-run this worker on Gemini 4 Carbon';
        btnSmarter.addEventListener('click', () => void aura.retryAgentSmarter(a.id));
        actions.appendChild(btnSmarter);
      }

      const btnPause = document.createElement('button');
      btnPause.className = 'btn-ghost tiny';
      btnPause.textContent = a.status === 'paused' ? 'Resume' : 'Pause';
      btnPause.addEventListener('click', () => void aura.toggleAgentPause(a.id));

      const btnDel = document.createElement('button');
      btnDel.className = 'btn-ghost tiny';
      btnDel.textContent = 'Delete';
      btnDel.addEventListener('click', () => void aura.removeAgent(a.id));

      actions.appendChild(btnPause);
      actions.appendChild(btnDel);
      card.appendChild(actions);

      agentsList.appendChild(card);
    }
  }

  agentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = agentPrompt.value.trim();
    if (!prompt) {
      agentPrompt.focus();
      return;
    }
    const kind = agentKind.value;
    const mins = Math.max(1, Number(agentMinutes.value) || (kind === 'reminder' ? 10 : 30));
    agentPrompt.value = '';
    await aura.createAgent({
      kind,
      title: prompt.slice(0, 52),
      prompt,
      intervalMinutes: kind === 'watcher' ? mins : undefined,
      delayMinutes: kind === 'reminder' ? mins : undefined,
      useLocalQwen: agentLocal.checked,
    });
    showStatus(`Spun up background ${kind} agent!`, 3200);
  });

  document.getElementById('chip-clip').addEventListener('click', async () => {
    const clip = await aura.readClipboard();
    if (!clip.text) {
      showStatus('Clipboard is empty', 3000);
      return;
    }
    const extra = chatInput.value.trim() || 'Briefly explain or help with what I just copied:';
    chatInput.value = '';
    void handleUserPrompt(`${extra}\n\n${clip.text}`);
  });

  document.getElementById('chip-deep').addEventListener('click', async () => {
    const question = chatInput.value.trim();
    if (!question) {
      chatInput.placeholder = 'Ask a tough question for Deep Thinker (Carbon / Neon), then click Think deeper…';
      chatInput.focus();
      return;
    }
    chatInput.value = '';
    orb.setState('thinking');
    showStatus('Deep Thinking (higher model)…', 0);
    appendChat({ role: 'user', text: question, source: 'Deep Thinker Request' });
    try {
      const res = await aura.askDeepThinkerDirect(question);
      appendChat({
        role: 'assistant',
        text: res.answer,
        source: `Deep Thinker • ${res.modelUsed}`,
      });
      orb.setState('idle');
      showStatus(`Deep analysis complete (${res.modelUsed})`, 4000);
    } catch (err) {
      orb.setState('error');
      appendChat({ role: 'system', text: String(err?.message || err), source: 'Deep Thinker Error' });
    }
  });

  document.getElementById('chip-img').addEventListener('click', async () => {
    const prompt = chatInput.value.trim();
    if (!prompt) {
      chatInput.placeholder = 'Describe the custom image to generate, then click Generate image…';
      chatInput.focus();
      return;
    }
    chatInput.value = '';
    orb.setState('painting');
    showStatus('Painting custom image…', 0);
    appendChat({ role: 'user', text: `Generate image: ${prompt}`, source: 'Nano Banana' });
    try {
      const img = await aura.generateImageDirect({ prompt, aspectRatio: '1:1' });
      appendChat({
        role: 'assistant',
        text: `Generated via ${img.modelUsed} — saved to ${img.filePath}`,
        source: img.modelUsed,
        imageDataUrl: img.dataUrl,
      });
      orb.setState('idle');
      await showVisualPopCard({
        kind: 'image',
        title: 'Generated Image',
        caption: `${prompt} — saved to ${img.filePath}`,
        src: img.dataUrl,
        filePath: img.filePath,
        durationSec: settings.mediaAutoCollapseSec,
      });
    } catch (err) {
      orb.setState('error');
      appendChat({ role: 'system', text: String(err?.message || err), source: 'Image Gen Error' });
    }
  });

  document.getElementById('chip-web').addEventListener('click', async () => {
    const query = chatInput.value.trim();
    if (!query) {
      chatInput.placeholder = 'Type what to search live online, then click Live web search…';
      chatInput.focus();
      return;
    }
    chatInput.value = '';
    orb.setState('searching');
    showStatus('Searching live web…', 0);
    appendChat({ role: 'user', text: query, source: 'Live Web Search' });
    try {
      const res = await aura.searchWebDirect(query);
      appendChat({
        role: 'assistant',
        text: res.answer,
        source: `Live Web Search (${res.modelUsed})`,
        links: res.sources,
      });
      orb.setState('idle');
      showStatus('Web search complete');
    } catch (err) {
      orb.setState('error');
      appendChat({ role: 'system', text: String(err?.message || err), source: 'Web Search Error' });
    }
  });

  document.getElementById('chip-qwen').addEventListener('click', () => {
    const prompt = chatInput.value.trim() || 'Give me a polite 1-sentence butler status check.';
    chatInput.value = '';
    void handleUserPrompt(prompt, { forceLocal: true });
  });

  document.getElementById('chip-ag').addEventListener('click', async () => {
    const task = chatInput.value.trim();
    if (!task) {
      chatInput.placeholder = 'Describe the Windows PC action to execute, then click Control PC…';
      chatInput.focus();
      return;
    }
    chatInput.value = '';
    orb.setState('acting');
    showStatus('Operating Windows PC…', 0);
    appendChat({ role: 'user', text: task, source: 'Direct PC Control' });
    const res = await aura.triggerAntigravity({ task, complexity: 'advanced' });
    appendChat({
      role: 'assistant',
      text: res.summary,
      source: res.tierUsed,
      imageDataUrl: res.lastScreenshotDataUrl,
    });
    orb.setState('idle');
    showStatus('Desktop action finished');
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      if (btn.dataset.tab === 'chat') {
        requestAnimationFrame(() => {
          chatFeed.scrollTop = chatFeed.scrollHeight;
        });
      }
    });
  });

  document.querySelectorAll('.wtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.wtab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.wtab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`wtab-${btn.dataset.wtab}`).classList.add('active');
    });
  });

  // Safety Approval Banner
  btnApproveYes.addEventListener('click', () => {
    if (!currentApprovalId) return;
    void aura.resolveApproval(currentApprovalId, 'approve');
    currentApprovalId = null;
    approvalBanner.classList.add('hidden');
  });
  btnApproveAuto.addEventListener('click', () => {
    if (!currentApprovalId) return;
    void aura.resolveApproval(currentApprovalId, 'auto');
    currentApprovalId = null;
    approvalBanner.classList.add('hidden');
    showStatus('Auto-authorize enabled');
  });
  btnApproveNo.addEventListener('click', () => {
    if (!currentApprovalId) return;
    void aura.resolveApproval(currentApprovalId, 'cancel');
    currentApprovalId = null;
    approvalBanner.classList.add('hidden');
  });

  // ==================== MIC PICKER & LIVE TEST METER ====================
  async function populateMicDevices() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      selectMicDevice.innerHTML = '<option value="">System Default Microphone</option>';
      for (const m of mics) {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `Microphone (${m.deviceId.slice(0, 8)})`;
        if (m.deviceId === settings.micDeviceId) opt.selected = true;
        selectMicDevice.appendChild(opt);
      }
    } catch {
      // ignore
    }
  }

  function stopMicTest() {
    testingMic = false;
    btnTestMic.textContent = 'Test Mic';
    audio.setMeterCallback(null);
    micMeterFill.style.width = '0%';
    if (!liveConnected && !offlineAutoActive && !pttRecording) {
      audio.stopMic();
    }
  }

  btnTestMic.addEventListener('click', async () => {
    if (testingMic) {
      stopMicTest();
      return;
    }
    testingMic = true;
    btnTestMic.textContent = 'Stop Test';
    audio.setDeviceId(selectMicDevice.value);
    audio.setMeterCallback((lvl) => {
      micMeterFill.style.width = `${Math.round(lvl * 100)}%`;
    });
    try {
      await audio.startMic();
      await populateMicDevices(); // refresh labels now that mic permission is active
    } catch {
      stopMicTest();
    }
  });

  selectMicDevice.addEventListener('change', () => {
    audio.setDeviceId(selectMicDevice.value);
  });
  btnRefreshMics.addEventListener('click', () => void populateMicDevices());

  // ==================== INTERACTIVE GLOBAL HOTKEY RECORDER ====================
  function keyEventToElectronAccelerator(e) {
    const mods = [];
    if (e.ctrlKey) mods.push('CommandOrControl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');

    const ignoreKeys = new Set(['Control', 'Shift', 'Alt', 'Meta']);
    if (ignoreKeys.has(e.key)) return null;

    let keyName = e.key;
    if (e.code === 'Space') keyName = 'Space';
    else if (e.code === 'CapsLock') keyName = 'CapsLock';
    else if (/^F\d{1,2}$/.test(e.key)) keyName = e.key;
    else if (keyName.length === 1) keyName = keyName.toUpperCase();
    else if (keyName === 'Escape') return 'CANCEL';

    if (!mods.length && !/^F\d{1,2}$/.test(keyName) && keyName !== 'CapsLock') return null;
    return [...mods, keyName].join('+');
  }

  async function refreshHotkeyBadge() {
    hotkeyInfo = await aura.getHotkeyStatus();
    pendingHotkey = hotkeyInfo.shortcut || settings.pttHotkey || 'CommandOrControl+Space';
    hotkeyDisplay.textContent = formatHotkeyLabel(pendingHotkey);
    hotkeyStatusBadge.className = hotkeyInfo.ok ? 'badge ok' : 'badge warn';
    hotkeyStatusBadge.textContent = hotkeyInfo.ok ? 'Active Globally ✓' : 'Not Active';
  }

  btnRecordHotkey.addEventListener('click', () => {
    recordingHotkey = true;
    hotkeyDisplay.classList.add('recording');
    hotkeyDisplay.textContent = 'Press key combo…';
    hotkeyFeedback.className = 'feedback-line';
    hotkeyFeedback.textContent = 'Press e.g. Ctrl+Space, Alt+A, F8, or CapsLock (Esc to cancel)';
  });

  window.addEventListener('keydown', async (e) => {
    if (!recordingHotkey) return;
    e.preventDefault();
    e.stopPropagation();
    const acc = keyEventToElectronAccelerator(e);
    if (!acc) return;

    recordingHotkey = false;
    hotkeyDisplay.classList.remove('recording');
    if (acc === 'CANCEL') {
      hotkeyDisplay.textContent = formatHotkeyLabel(pendingHotkey);
      hotkeyFeedback.textContent = 'Cancelled.';
      return;
    }

    settings = await aura.updateSettings({ pttHotkey: acc });
    await refreshHotkeyBadge();
    refreshModeBadges();
    hotkeyFeedback.className = hotkeyInfo.ok ? 'feedback-line ok' : 'feedback-line err';
    hotkeyFeedback.textContent = hotkeyInfo.ok
      ? `Saved! Hold ${formatHotkeyLabel(acc)} from any Windows app to talk.`
      : `Could not map ${formatHotkeyLabel(acc)} — try Ctrl+Space, Alt+A, or F8.`;
  });

  btnResetHotkey.addEventListener('click', async () => {
    recordingHotkey = false;
    hotkeyDisplay.classList.remove('recording');
    settings = await aura.updateSettings({ pttHotkey: 'CommandOrControl+Space' });
    await refreshHotkeyBadge();
    refreshModeBadges();
    hotkeyFeedback.className = 'feedback-line ok';
    hotkeyFeedback.textContent = 'Reset global Hold-to-Talk hotkey to Ctrl+Space.';
  });

  // ==================== SETTINGS / SETUP WIZARD ====================
  function populateOfflineVoices() {
    const neuralPresets = [
      { value: 'en-GB-RyanNeural', label: 'British Gentleman — Ryan (Neural $0, Recommended)' },
      { value: 'en-GB-ThomasNeural', label: 'British Classic Butler — Thomas (Neural $0)' },
      { value: 'en-GB-SoniaNeural', label: 'British Refined — Sonia (Neural $0)' },
      { value: 'en-US-GuyNeural', label: 'American Warm — Guy (Neural $0)' },
      { value: 'en-US-AriaNeural', label: 'American Crisp — Aria (Neural $0)' },
      { value: 'en-AU-WilliamNeural', label: 'Australian — William (Neural $0)' },
    ];
    selectOfflineVoice.innerHTML = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = 'Auto — British Gentleman Neural (Ryan, $0 + Offline Fallback)';
    if (!settings.offlineVoiceName) autoOpt.selected = true;
    selectOfflineVoice.appendChild(autoOpt);

    const neuralGroup = document.createElement('optgroup');
    neuralGroup.label = 'Natural Neural Voices ($0 — Recommended)';
    for (const p of neuralPresets) {
      const opt = document.createElement('option');
      opt.value = p.value;
      opt.textContent = p.label;
      if (p.value === settings.offlineVoiceName) opt.selected = true;
      neuralGroup.appendChild(opt);
    }
    selectOfflineVoice.appendChild(neuralGroup);

    if ('speechSynthesis' in window) {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length) {
        const sapiGroup = document.createElement('optgroup');
        sapiGroup.label = 'Offline Windows SAPI Voices (100% Air-Gapped)';
        for (const v of voices) {
          const opt = document.createElement('option');
          opt.value = v.name;
          opt.textContent = `${v.name} (${v.lang})`;
          if (v.name === settings.offlineVoiceName) opt.selected = true;
          sapiGroup.appendChild(opt);
        }
        selectOfflineVoice.appendChild(sapiGroup);
      }
    }
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = populateOfflineVoices;
    populateOfflineVoices();
  }

  async function populateDisplays() {
    const displays = await aura.listDisplays();
    selectMonitorMode.innerHTML =
      '<option value="cursor">Auto (Monitor where mouse cursor is)</option><option value="primary">Primary Monitor Only</option>';
    for (const d of displays) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.label;
      selectMonitorMode.appendChild(opt);
    }
    selectMonitorMode.value = settings.monitorMode || 'cursor';
  }

  document.querySelectorAll('#theme-swatches .swatch').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
  });
  selectAvatarStyle.addEventListener('change', () =>
    applyAvatarAppearance(selectAvatarStyle.value, selectAvatarSize.value)
  );
  selectAvatarSize.addEventListener('change', () =>
    applyAvatarAppearance(selectAvatarStyle.value, selectAvatarSize.value)
  );
  rangeOpacity.addEventListener('input', () => applyPanelOpacity(rangeOpacity.value));
  rangeWakeSens?.addEventListener('input', () => {
    const pct = Number(rangeWakeSens.value) || 84;
    const label = pct >= 88 ? 'Ultra-Strict' : pct >= 80 ? 'TV-Proof' : pct >= 72 ? 'Balanced' : 'Loose';
    if (wakeSensVal) wakeSensVal.textContent = `${pct}% — ${label}`;
  });
  rangeCollapse.addEventListener('input', () => applyCollapseLabel(rangeCollapse.value));
  btnBrowseFolder.addEventListener('click', async () => {
    const picked = await aura.pickFolder(inputSaveDir.value);
    if (picked) inputSaveDir.value = picked;
  });

  btnCopyDebug.addEventListener('click', async () => {
    await aura.copyDebugReport({
      liveConnected,
      offlineAutoActive,
      metrics,
    });
    debugFeedback.className = 'feedback-line ok';
    debugFeedback.textContent = 'Copied redacted debug report to clipboard!';
  });

  let pendingUpdateInfo = null;
  let updateState = 'idle'; // 'idle' | 'available' | 'downloading' | 'ready'

  function applyUpdateUiState() {
    if (updateState === 'idle' || !pendingUpdateInfo) {
      btnCheckUpdate.textContent = 'Check Updates';
      btnCheckUpdate.className = 'btn-ghost tiny';
      updateBanner?.classList.add('hidden');
      return;
    }
    const ver = pendingUpdateInfo.latestVersion || '';
    updateBanner?.classList.remove('hidden');

    if (updateState === 'available') {
      btnCheckUpdate.textContent = `Update to v${ver}`;
      btnCheckUpdate.className = 'btn-accent tiny';
      if (updateBannerText) updateBannerText.textContent = `✨ Mr. Handy v${ver} is available`;
      if (btnBannerUpdate) {
        btnBannerUpdate.textContent = 'Update Now';
        btnBannerUpdate.disabled = false;
      }
      updateProgressWrap?.classList.add('hidden');
    } else if (updateState === 'downloading') {
      btnCheckUpdate.className = 'btn-accent tiny';
      if (btnBannerUpdate) btnBannerUpdate.disabled = true;
      updateProgressWrap?.classList.remove('hidden');
    } else if (updateState === 'ready') {
      btnCheckUpdate.textContent = `Restart & Install v${ver} ✓`;
      btnCheckUpdate.className = 'btn-accent tiny';
      if (updateBannerText) updateBannerText.textContent = `✓ Mr. Handy v${ver} ready to install`;
      if (btnBannerUpdate) {
        btnBannerUpdate.textContent = 'Restart & Install ✓';
        btnBannerUpdate.disabled = false;
      }
      if (updateProgressFill) updateProgressFill.style.width = '100%';
      updateProgressWrap?.classList.remove('hidden');
    }
  }

  async function triggerUpdateDownloadOrInstall() {
    if (updateState === 'ready') {
      showStatus('Installing update & restarting…', 0);
      debugFeedback.className = 'feedback-line ok';
      debugFeedback.textContent = 'Launching silent in-place installer & restarting Mr. Handy…';
      const res = await aura.installDownloadedUpdate();
      if (!res?.ok) {
        debugFeedback.className = 'feedback-line err';
        debugFeedback.textContent = res?.message || 'Could not launch installer.';
      }
      return;
    }
    if (updateState === 'downloading' || !pendingUpdateInfo?.downloadUrl) return;
    if (!/\.exe(\?|$)/i.test(pendingUpdateInfo.downloadUrl)) {
      await aura.openExternal(pendingUpdateInfo.releaseUrl || pendingUpdateInfo.downloadUrl);
      return;
    }
    updateState = 'downloading';
    applyUpdateUiState();
    btnCheckUpdate.textContent = 'Downloading 0%…';
    if (updateBannerText) updateBannerText.textContent = `Downloading v${pendingUpdateInfo.latestVersion}…`;
    debugFeedback.className = 'feedback-line';
    debugFeedback.textContent = `Downloading Mr. Handy v${pendingUpdateInfo.latestVersion}…`;

    const res = await aura.downloadUpdate({
      downloadUrl: pendingUpdateInfo.downloadUrl,
      version: pendingUpdateInfo.latestVersion,
      assetName: pendingUpdateInfo.assetName,
    });
    if (res?.ok) {
      updateState = 'ready';
      applyUpdateUiState();
      debugFeedback.className = 'feedback-line ok';
      debugFeedback.textContent = `Mr. Handy v${pendingUpdateInfo.latestVersion} verified & ready! Click Restart & Install to upgrade.`;
      showStatus(`Update v${pendingUpdateInfo.latestVersion} ready — click Restart & Install!`, 7000);
    } else {
      updateState = 'available';
      applyUpdateUiState();
      debugFeedback.className = 'feedback-line err';
      debugFeedback.textContent = `Download failed: ${res?.error || 'unknown error'}`;
      showStatus(`Update download failed`, 5000);
    }
  }

  btnBannerUpdate?.addEventListener('click', () => void triggerUpdateDownloadOrInstall());
  btnBannerNotes?.addEventListener('click', () => {
    if (pendingUpdateInfo?.releaseUrl) void aura.openExternal(pendingUpdateInfo.releaseUrl);
  });
  btnBannerDismiss?.addEventListener('click', () => updateBanner?.classList.add('hidden'));

  btnCheckUpdate.addEventListener('click', async () => {
    if (updateState === 'available' || updateState === 'ready') {
      await triggerUpdateDownloadOrInstall();
      return;
    }
    if (updateState === 'downloading') return;
    debugFeedback.className = 'feedback-line';
    debugFeedback.textContent = 'Checking GitHub Releases for updates…';
    const res = await aura.checkForUpdate();
    if (!res.ok) {
      debugFeedback.className = 'feedback-line err';
      debugFeedback.textContent = `Update check failed: ${res.error || 'network error'}`;
      return;
    }
    if (res.updateAvailable) {
      pendingUpdateInfo = res;
      updateState =
        res.readyInstaller && res.readyInstaller.version === res.latestVersion ? 'ready' : 'available';
      applyUpdateUiState();
      debugFeedback.className = 'feedback-line ok';
      debugFeedback.textContent =
        updateState === 'ready'
          ? `Mr. Handy v${res.latestVersion} is already downloaded — click Restart & Install!`
          : `New build available: v${res.latestVersion} (current: v${res.currentVersion}). Click “Update to v${res.latestVersion}” to download & install in-app!`;
    } else {
      pendingUpdateInfo = null;
      updateState = 'idle';
      applyUpdateUiState();
      debugFeedback.className = 'feedback-line ok';
      debugFeedback.textContent = `You’re up to date! (v${res.currentVersion})`;
    }
  });

  selectExtProvider.addEventListener('change', () => {
    if (selectExtProvider.value === 'openrouter') {
      inputExtUrl.value = 'https://openrouter.ai/api/v1';
      if (!inputExtModel.value.includes('/')) inputExtModel.value = 'anthropic/claude-sonnet-4';
    } else if (selectExtProvider.value === 'openai') {
      inputExtUrl.value = 'https://api.openai.com/v1';
      if (inputExtModel.value.includes('/')) inputExtModel.value = 'gpt-5';
    }
  });

  async function runSystemScan() {
    const lmStatus = document.getElementById('status-lmstudio');
    const lmDetail = document.getElementById('detail-lmstudio');
    const handyStatus = document.getElementById('status-handy');
    const handyDetail = document.getElementById('detail-handy');
    const agStatus = document.getElementById('status-antigravity');
    const agDetail = document.getElementById('detail-antigravity');

    lmStatus.textContent = 'Scanning…';
    handyStatus.textContent = 'Scanning…';
    agStatus.textContent = 'Scanning…';

    lastScan = await aura.scanSystem();

    const btnLmStart = document.getElementById('btn-start-lmserver');
    const btnWmcpInstall = document.getElementById('btn-install-wmcp');
    const btnHandyInstall = document.getElementById('btn-install-handy');

    if (lastScan.lmStudio.serverRunning) {
      lmStatus.className = 'badge ok';
      lmStatus.textContent = lastScan.lmStudio.hasQwen4 ? 'Qwen4 Ready ✓' : 'Server Running ✓';
      lmDetail.textContent =
        lastScan.lmStudio.models.length > 0
          ? `Detected models: ${lastScan.lmStudio.models.join(', ')}`
          : 'LM Studio server is up, but no model is loaded yet.';
      if (btnLmStart) {
        btnLmStart.className = 'btn-ghost tiny';
        btnLmStart.textContent = 'Server Running ✓';
      }
      if (lastScan.lmStudio.hasQwen4) {
        const qwenModel = lastScan.lmStudio.models.find((m) => m.toLowerCase().includes('qwen4'));
        if (qwenModel) inputLmModel.value = qwenModel;
      }
    } else if (lastScan.lmStudio.installed) {
      lmStatus.className = 'badge warn';
      lmStatus.textContent = 'Installed (Server Off)';
      lmDetail.textContent = 'Click "Start Local Server" below to wake LM Studio on port 1234.';
      if (btnLmStart) {
        btnLmStart.className = 'btn-accent tiny';
        btnLmStart.textContent = 'Start Local Server';
      }
    } else {
      lmStatus.className = 'badge warn';
      lmStatus.textContent = 'Not Found';
      lmDetail.textContent = 'Install LM Studio and download qwen/qwen4-35b-a3b for $0 local AI.';
      if (btnLmStart) {
        btnLmStart.className = 'btn-ghost tiny';
        btnLmStart.textContent = 'Start Local Server';
      }
    }

    if (lastScan.handy.installed) {
      handyStatus.className = 'badge ok';
      handyStatus.textContent = 'Handy + Win Mic ✓';
      handyDetail.textContent = `Pre-warmed Windows Offline Mic ready + Handy at ${lastScan.handy.installPath}`;
      if (btnHandyInstall) {
        btnHandyInstall.className = 'btn-ghost tiny';
        btnHandyInstall.textContent = 'Installed ✓';
      }
    } else {
      handyStatus.className = 'badge ok';
      handyStatus.textContent = 'Win Offline Mic ✓';
      handyDetail.textContent = 'Pre-warmed Windows offline mic works now (both PTT & AUTO).';
      if (btnHandyInstall) {
        btnHandyInstall.className = 'btn-accent tiny';
        btnHandyInstall.textContent = 'Install Handy (winget)';
      }
    }

    const agParts = [];
    if (lastScan.antigravity.hasWindowsDesktopMcp) agParts.push('Direct Windows-MCP ✓');
    else agParts.push('Windows-MCP not installed yet — click Install Windows-MCP');
    if (lastScan.antigravity.hasLmStudioMcp) agParts.push('lmstudio-qwen MCP ✓');
    if (lastScan.antigravity.cliInstalled) agParts.push('agy CLI ✓');

    agStatus.className = lastScan.antigravity.hasWindowsDesktopMcp ? 'badge ok' : 'badge warn';
    agStatus.textContent = lastScan.antigravity.hasWindowsDesktopMcp ? 'Direct Control ✓' : 'Install Ready';
    agDetail.textContent = agParts.join(' • ');
    if (btnWmcpInstall) {
      btnWmcpInstall.className = lastScan.antigravity.hasWindowsDesktopMcp ? 'btn-ghost tiny' : 'btn-accent tiny';
      btnWmcpInstall.textContent = lastScan.antigravity.hasWindowsDesktopMcp ? 'Installed ✓' : 'Install Windows-MCP';
    }
  }

  function selectWizardTab(tabName) {
    const target = tabName || 'connections';
    document.querySelectorAll('.wtab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.wtab === target);
    });
    document.querySelectorAll('.wtab-pane').forEach((p) => {
      p.classList.toggle('active', p.id === `wtab-${target}`);
    });
  }

  // ==================== INTERNAL LOGS & DEBUG VIEWER ====================
  let cachedActivityLogs = [];

  function updateLogsErrorBadge() {
    if (!logsErrorPill) return;
    const errCount = cachedActivityLogs.filter((e) => e.level === 'error' || e.level === 'warn').length;
    logsErrorPill.textContent = String(errCount);
    logsErrorPill.classList.toggle('hidden', errCount === 0);
  }

  function renderActivityLogs() {
    if (!logsListEl) return;
    const q = (inputLogsSearch?.value || '').trim().toLowerCase();
    const filter = selectLogsFilter?.value || 'all';
    const filtered = cachedActivityLogs.filter((e) => {
      if (filter === 'errors' && e.level !== 'error' && e.level !== 'warn' && e.category !== 'error') return false;
      if (filter !== 'all' && filter !== 'errors' && e.category !== filter) return false;
      if (!q) return true;
      return `${e.source || ''} ${e.summary || ''} ${e.detail || ''}`.toLowerCase().includes(q);
    });

    logsListEl.innerHTML = '';
    if (!filtered.length) {
      logsListEl.innerHTML = '<div class="helper-text" style="padding:10px 4px;">No matching log entries yet.</div>';
      return;
    }

    for (const entry of filtered.slice(0, 250)) {
      const row = document.createElement('div');
      const lvlClass = entry.level === 'error' ? 'lvl-error' : entry.level === 'warn' ? 'lvl-warn' : '';
      const catClass = `cat-${entry.category || 'system'}`;
      row.className = `log-row ${lvlClass} ${catClass}`.trim();

      const head = document.createElement('div');
      head.className = 'log-row-head';

      const timeEl = document.createElement('span');
      timeEl.className = 'log-time';
      try {
        timeEl.textContent = new Date(entry.ts).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
      } catch {
        timeEl.textContent = '';
      }

      const tag = document.createElement('span');
      const tagKey =
        entry.level === 'error'
          ? 'error'
          : entry.level === 'warn'
            ? 'warn'
            : entry.category || 'system';
      tag.className = `log-tag t-${tagKey}`;
      tag.textContent = tagKey;

      const src = document.createElement('span');
      src.className = 'log-source';
      src.textContent = entry.source || 'System';

      head.append(timeEl, tag, src);
      row.appendChild(head);

      const sum = document.createElement('div');
      sum.className = 'log-summary';
      sum.textContent = entry.summary || '';
      row.appendChild(sum);

      if (entry.detail) {
        const det = document.createElement('details');
        det.className = 'log-detail';
        const s = document.createElement('summary');
        s.textContent = 'Show raw detail';
        const pre = document.createElement('pre');
        pre.textContent = entry.detail;
        det.append(s, pre);
        row.appendChild(det);
      }

      logsListEl.appendChild(row);
    }
  }

  async function refreshActivityLogs() {
    if (typeof aura.listActivityLogs !== 'function') return;
    const rows = await aura.listActivityLogs(350);
    cachedActivityLogs = Array.isArray(rows) ? rows : [];
    updateLogsErrorBadge();
    renderActivityLogs();
  }

  inputLogsSearch?.addEventListener('input', renderActivityLogs);
  selectLogsFilter?.addEventListener('change', renderActivityLogs);
  btnLogsOpen?.addEventListener('click', () => void aura.openActivityLogFile());
  btnLogsClear?.addEventListener('click', async () => {
    await aura.clearActivityLogs();
    cachedActivityLogs = [];
    updateLogsErrorBadge();
    renderActivityLogs();
    if (logsFeedbackEl) {
      logsFeedbackEl.className = 'feedback-line ok';
      logsFeedbackEl.textContent = 'Logs cleared.';
    }
  });
  btnLogsCopyAll?.addEventListener('click', async () => {
    const text = cachedActivityLogs
      .map(
        (e) =>
          `[${new Date(e.ts).toISOString()}] [${String(e.level).toUpperCase()}/${e.category}] (${e.source}) ${e.summary}${
            e.detail ? `\n  DETAIL: ${e.detail}` : ''
          }`
      )
      .join('\n');
    await navigator.clipboard.writeText(text || '(No logs)');
    if (logsFeedbackEl) {
      logsFeedbackEl.className = 'feedback-line ok';
      logsFeedbackEl.textContent = `Copied ${cachedActivityLogs.length} log entries to clipboard!`;
    }
  });
  btnLogsCopyErr?.addEventListener('click', async () => {
    const errs = cachedActivityLogs.filter((e) => e.level === 'error' || e.level === 'warn' || e.category === 'error');
    const text = errs
      .map(
        (e) =>
          `[${new Date(e.ts).toISOString()}] [${String(e.level).toUpperCase()}] (${e.source}) ${e.summary}${
            e.detail ? `\n  DETAIL: ${e.detail}` : ''
          }`
      )
      .join('\n');
    await navigator.clipboard.writeText(text || '(No errors or warnings recorded)');
    if (logsFeedbackEl) {
      logsFeedbackEl.className = 'feedback-line ok';
      logsFeedbackEl.textContent = `Copied ${errs.length} error/warning entries to clipboard!`;
    }
  });

  if (typeof aura.onActivityLogEntry === 'function') {
    aura.onActivityLogEntry((entry) => {
      if (!entry) return;
      cachedActivityLogs.unshift(entry);
      if (cachedActivityLogs.length > 500) cachedActivityLogs.pop();
      updateLogsErrorBadge();
      if (currentView === 'wizard') renderActivityLogs();
    });
  }
  if (typeof aura.onActivityLogCleared === 'function') {
    aura.onActivityLogCleared(() => {
      cachedActivityLogs = [];
      updateLogsErrorBadge();
      if (currentView === 'wizard') renderActivityLogs();
    });
  }

  window.addEventListener('error', (ev) => {
    aura.recordActivityLog({
      level: 'error',
      category: 'error',
      source: 'Renderer UI',
      summary: ev?.message || 'Uncaught renderer error',
      detail: ev?.error?.stack || `${ev?.filename || ''}:${ev?.lineno || ''}`,
    });
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const msg = String(ev?.reason?.message || ev?.reason || 'Unhandled promise rejection');
    aura.recordActivityLog({
      level: 'error',
      category: 'error',
      source: 'Renderer Promise',
      summary: msg,
      detail: ev?.reason?.stack || msg,
    });
  });

  // ==================== EXPANDABLE PERSISTENT MEMORY MANAGER ====================
  async function refreshMemoryList() {
    const rawList = await aura.listMemories();
    const allItems = Array.isArray(rawList) ? rawList : [];
    const pendingCount = allItems.filter((m) => m.status === 'suggested').length;
    if (memPendingPill) {
      memPendingPill.textContent = String(pendingCount);
      memPendingPill.classList.toggle('hidden', pendingCount === 0);
    }

    const q = (inputMemSearch?.value || '').trim().toLowerCase();
    const filter = selectMemFilter?.value || 'all';
    const list = allItems.filter((m) => {
      if (filter === 'pending' && m.status !== 'suggested') return false;
      if (filter !== 'all' && filter !== 'pending' && m.category !== filter) return false;
      if (q && !`${m.title} ${m.details} ${m.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (!allItems.length) {
      memoryList.innerHTML =
        '<div class="empty-hint">No persistent memories saved yet. Tell Mr. Handy <em>“Remember that I prefer Firefox”</em> or click <strong>+ Add Memory</strong> above!</div>';
      return;
    }
    if (!list.length) {
      memoryList.innerHTML = '<div class="empty-hint">No memories match your current search/filter.</div>';
      return;
    }

    memoryList.innerHTML = '';
    for (const m of list) {
      const isPending = m.status === 'suggested';
      const item = document.createElement('div');
      item.className = isPending ? 'mem-item pending expanded' : 'mem-item';

      const head = document.createElement('div');
      head.className = 'mem-head';
      head.innerHTML =
        `<div class="mem-head-left">` +
        `<span class="mem-chevron">▸</span>` +
        `<span class="mem-title">${escapeHtml(m.title)}</span>` +
        `</div>` +
        `<div style="display:flex;align-items:center;gap:5px;flex-shrink:0">` +
        (isPending ? `<span class="mem-pending-badge">PENDING</span>` : '') +
        `<span class="mem-cat ${escapeHtml(m.category)}">${escapeHtml(m.category)}</span>` +
        `</div>`;
      head.addEventListener('click', () => item.classList.toggle('expanded'));

      const body = document.createElement('div');
      body.className = 'mem-body';

      const renderViewMode = () => {
        body.innerHTML = '';
        const p = document.createElement('div');
        p.className = 'mem-details-text';
        p.textContent = m.details || '(No details)';
        body.appendChild(p);

        const acts = document.createElement('div');
        acts.className = 'mem-actions';

        if (isPending) {
          const btnApprove = document.createElement('button');
          btnApprove.type = 'button';
          btnApprove.className = 'btn-accent tiny';
          btnApprove.textContent = '✓ Keep';
          btnApprove.addEventListener('click', async () => {
            await aura.approveMemory(m.id);
            await refreshMemoryList();
    await refreshUserProfile();
          });
          acts.appendChild(btnApprove);
        }

        const btnEdit = document.createElement('button');
        btnEdit.type = 'button';
        btnEdit.className = 'btn-ghost tiny';
        btnEdit.textContent = '✎ Edit';
        btnEdit.addEventListener('click', () => renderEditMode());

        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.className = 'btn-ghost tiny';
        btnDel.textContent = isPending ? '✕ Dismiss' : '🗑 Delete';
        btnDel.addEventListener('click', async () => {
          await aura.removeMemory(m.id);
          await refreshMemoryList();
    await refreshUserProfile();
        });

        acts.appendChild(btnEdit);
        acts.appendChild(btnDel);
        body.appendChild(acts);
      };

      const renderEditMode = () => {
        body.innerHTML = '';
        const titleInput = document.createElement('input');
        titleInput.type = 'text';
        titleInput.className = 'mem-edit-area';
        titleInput.value = m.title;

        const catSel = document.createElement('select');
        catSel.className = 'mem-edit-area';
        for (const c of ['preference', 'project', 'note']) {
          const opt = document.createElement('option');
          opt.value = c;
          opt.textContent = c.charAt(0).toUpperCase() + c.slice(1);
          if (c === m.category) opt.selected = true;
          catSel.appendChild(opt);
        }

        const detArea = document.createElement('textarea');
        detArea.className = 'mem-edit-area';
        detArea.rows = 3;
        detArea.value = m.details;

        const acts = document.createElement('div');
        acts.className = 'mem-actions';

        const btnSave = document.createElement('button');
        btnSave.type = 'button';
        btnSave.className = 'btn-accent tiny';
        btnSave.textContent = 'Save';
        btnSave.addEventListener('click', async () => {
          await aura.upsertMemory({
            id: m.id,
            title: titleInput.value.trim() || m.title,
            category: catSel.value,
            details: detArea.value.trim(),
          });
          await refreshMemoryList();
    await refreshUserProfile();
        });

        const btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.className = 'btn-ghost tiny';
        btnCancel.textContent = 'Cancel';
        btnCancel.addEventListener('click', () => renderViewMode());

        acts.appendChild(btnSave);
        acts.appendChild(btnCancel);
        body.appendChild(titleInput);
        body.appendChild(catSel);
        body.appendChild(detArea);
        body.appendChild(acts);
      };

      renderViewMode();
      item.appendChild(head);
      item.appendChild(body);
      memoryList.appendChild(item);
    }
  }

  async function refreshUserProfile() {
    const prof = await aura.getUserProfile();
    if (!prof) return;
    if (profLocation) profLocation.value = prof.location || '';
    if (profBrowser) profBrowser.value = prof.browser || '';
    if (profMusic) profMusic.value = prof.musicService || '';
    if (profUnits) profUnits.value = prof.units || '°F / mph';
  }

  btnSaveProfile?.addEventListener('click', async () => {
    await aura.updateUserProfile({
      location: profLocation?.value || '',
      browser: profBrowser?.value || '',
      musicService: profMusic?.value || '',
      units: profUnits?.value || '°F / mph',
    });
    showStatus('User Profile & Defaults saved!', 2600);
  });

  let cachedExternalModels = [];
  let lastAiRecommendation = null;

  document.querySelectorAll('[data-smart-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-smart-preset');
      if (val && inputExtModel) {
        inputExtModel.value = val;
        if (extFetchFeedback) {
          extFetchFeedback.className = 'feedback-line ok';
          extFetchFeedback.textContent = `Smart / Deep Thinking Model set to: ${val}`;
        }
      }
    });
  });

  function renderExternalModelDropdown() {
    if (!selectExtFetchedModel) return 0;
    const filter = selectExtPriceFilter ? selectExtPriceFilter.value : 'recommended';
    let filtered = cachedExternalModels.filter((m) => {
      if (filter === 'free') return Boolean(m.isFree);
      if (filter === 'budget') return Boolean(m.isFree || (m.promptPerM !== null && m.promptPerM < 1));
      if (filter === 'vision-tools') return Boolean(m.supportsVision && m.supportsTools);
      if (filter === 'fast') return Boolean(m.isFree || (m.promptPerM !== null && m.promptPerM <= 0.8));
      return true;
    });
    filtered = [...filtered];
    if (filter === 'fast') {
      filtered.sort((a, b) => (b.fastScore || 0) - (a.fastScore || 0));
    } else if (filter === 'smart') {
      filtered.sort((a, b) => (b.smartScore || 0) - (a.smartScore || 0));
    } else if (filter === 'recommended') {
      filtered.sort((a, b) => {
        const aRec = a.recommendedRole ? 1 : 0;
        const bRec = b.recommendedRole ? 1 : 0;
        if (aRec !== bRec) return bRec - aRec;
        return Math.max(b.fastScore || 0, b.smartScore || 0) - Math.max(a.fastScore || 0, a.smartScore || 0);
      });
    }
    selectExtFetchedModel.innerHTML = '';
    const hdr = document.createElement('option');
    hdr.value = '';
    hdr.textContent = filtered.length
      ? `— Pick from ${filtered.length} ranked models (${filter}) —`
      : `No models matched "${filter}"`;
    selectExtFetchedModel.appendChild(hdr);
    for (const m of filtered) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label || m.id;
      selectExtFetchedModel.appendChild(opt);
    }
    return filtered.length;
  }

  btnAiRecommendModels?.addEventListener('click', async () => {
    btnAiRecommendModels.textContent = 'Analyzing…';
    btnAiRecommendModels.disabled = true;
    try {
      if (!cachedExternalModels.length) {
        const f = await aura.fetchExternalModels(inputExtUrl.value, inputExtKey.value);
        if (f.ok && Array.isArray(f.detailed)) {
          cachedExternalModels = f.detailed;
          renderExternalModelDropdown();
        }
      }
      if (!cachedExternalModels.length) {
        if (extFetchFeedback) {
          extFetchFeedback.className = 'feedback-line err';
          extFetchFeedback.textContent = 'Fetch models first (check your OpenRouter URL/key).';
        }
        return;
      }
      const rec = await aura.recommendExternalModels({
        baseUrl: inputExtUrl.value,
        apiKey: inputExtKey.value,
        candidates: cachedExternalModels,
      });
      lastAiRecommendation = rec;
      if (extRecommendBox && extRecommendText) {
        extRecommendText.textContent = `✨ Recommended by ${rec.analyzedBy}: ${rec.summary} (Fast: ${rec.bestFast} • Free: ${rec.bestFree} • Smart: ${rec.bestSmart})`;
        extRecommendBox.classList.remove('hidden');
      }
    } finally {
      btnAiRecommendModels.textContent = '✨ AI Recommend';
      btnAiRecommendModels.disabled = false;
    }
  });

  btnApplyRecFast?.addEventListener('click', () => {
    if (!lastAiRecommendation) return;
    if (inputExtFastModel) inputExtFastModel.value = lastAiRecommendation.bestFast;
    if (inputExtModel) inputExtModel.value = lastAiRecommendation.bestSmart;
    if (extFetchFeedback) {
      extFetchFeedback.className = 'feedback-line ok';
      extFetchFeedback.textContent = `Applied Fast (${lastAiRecommendation.bestFast}) + Smart (${lastAiRecommendation.bestSmart}) — click Save & Launch!`;
    }
  });

  btnApplyRecFree?.addEventListener('click', () => {
    if (!lastAiRecommendation) return;
    if (inputExtFastModel) inputExtFastModel.value = lastAiRecommendation.bestFree;
    if (inputExtModel) inputExtModel.value = lastAiRecommendation.bestSmart;
    if (extFetchFeedback) {
      extFetchFeedback.className = 'feedback-line ok';
      extFetchFeedback.textContent = `Applied $0 Free (${lastAiRecommendation.bestFree}) + Smart (${lastAiRecommendation.bestSmart}) — click Save & Launch!`;
    }
  });

  // ==================== CUSTOM VOICE ROUTINES EDITOR ====================
  function renderVoiceRoutines() {
    if (!routinesListEl) return;
    const list = Array.isArray(settings.voiceRoutines) ? settings.voiceRoutines : [];
    routinesListEl.innerHTML = '';
    if (!list.length) {
      routinesListEl.innerHTML = '<div class="helper-text">No routines yet — add one below!</div>';
      return;
    }
    for (const r of list) {
      const row = document.createElement('div');
      row.className = 'routine-row';

      const meta = document.createElement('div');
      meta.className = 'routine-meta';
      const title = document.createElement('div');
      title.className = 'routine-name';
      title.textContent = `${r.name} — say “${r.trigger}”`;
      const steps = document.createElement('div');
      steps.className = 'routine-steps';
      steps.textContent = (r.steps || []).join(' → ');
      meta.append(title, steps);

      const actions = document.createElement('div');
      actions.className = 'routine-actions';
      const btnRun = document.createElement('button');
      btnRun.type = 'button';
      btnRun.className = 'btn-ghost tiny';
      btnRun.textContent = '▶ Run';
      btnRun.addEventListener('click', async () => {
        const res = await aura.runVoiceRoutine(r.trigger || r.name);
        showStatus(res?.text || `Ran ${r.name}`, 4000);
      });
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-ghost tiny';
      btnDel.textContent = '✕';
      btnDel.title = 'Delete routine';
      btnDel.addEventListener('click', async () => {
        const next = (settings.voiceRoutines || []).filter((x) => x.id !== r.id);
        settings = await aura.updateSettings({ voiceRoutines: next });
        renderVoiceRoutines();
      });
      actions.append(btnRun, btnDel);
      row.append(meta, actions);
      routinesListEl.appendChild(row);
    }
  }

  btnAddRoutine?.addEventListener('click', async () => {
    const name = (inputRoutineName?.value || '').trim();
    const trigger = (inputRoutineTrigger?.value || name).trim().toLowerCase();
    const steps = (inputRoutineSteps?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name || !trigger || !steps.length) {
      showStatus('Fill in Routine Name, Trigger Phrase, and at least one step', 3500);
      return;
    }
    const next = [
      ...(Array.isArray(settings.voiceRoutines) ? settings.voiceRoutines : []),
      { id: `routine-${Date.now()}`, name, trigger, steps },
    ];
    settings = await aura.updateSettings({ voiceRoutines: next });
    if (inputRoutineName) inputRoutineName.value = '';
    if (inputRoutineTrigger) inputRoutineTrigger.value = '';
    if (inputRoutineSteps) inputRoutineSteps.value = '';
    renderVoiceRoutines();
    showStatus(`Saved voice routine “${name}”!`, 3000);
  });

  selectExtPriceFilter?.addEventListener('change', () => {
    if (cachedExternalModels.length) {
      const count = renderExternalModelDropdown();
      if (extFetchFeedback) {
        extFetchFeedback.className = 'feedback-line ok';
        extFetchFeedback.textContent = `Showing ${count} models (${selectExtPriceFilter.value}) — pick one and click Use as Fast or Use as Smart.`;
      }
    }
  });

  btnSetExtFast?.addEventListener('click', () => {
    const val = selectExtFetchedModel?.value;
    if (!val) return;
    if (inputExtFastModel) inputExtFastModel.value = val;
    if (extFetchFeedback) {
      extFetchFeedback.className = 'feedback-line ok';
      extFetchFeedback.textContent = `Fast / Everyday Model set to: ${val}`;
    }
  });

  btnSetExtSmart?.addEventListener('click', () => {
    const val = selectExtFetchedModel?.value;
    if (!val) return;
    if (inputExtModel) inputExtModel.value = val;
    if (extFetchFeedback) {
      extFetchFeedback.className = 'feedback-line ok';
      extFetchFeedback.textContent = `Smart / Deep Model set to: ${val}`;
    }
  });

  selectExtProvider?.addEventListener('change', () => {
    const p = selectExtProvider.value;
    if (p === 'openrouter') {
      inputExtUrl.value = 'https://openrouter.ai/api/v1';
      if (inputExtFastModel && (!inputExtFastModel.value || inputExtFastModel.value.startsWith('gpt-'))) {
        inputExtFastModel.value = 'openrouter/free';
      }
      if (!inputExtModel.value || inputExtModel.value.startsWith('gpt-')) {
        inputExtModel.value = 'anthropic/claude-sonnet-4';
      }
    } else if (p === 'openai') {
      inputExtUrl.value = 'https://api.openai.com/v1';
      if (inputExtFastModel && (!inputExtFastModel.value || inputExtFastModel.value.includes('/'))) {
        inputExtFastModel.value = 'gpt-4o-mini';
      }
      if (!inputExtModel.value || inputExtModel.value.includes('/')) {
        inputExtModel.value = 'gpt-4.1';
      }
    }
  });

  inputMemSearch?.addEventListener('input', () => void refreshMemoryList());
  selectMemFilter?.addEventListener('change', () => void refreshMemoryList());

  btnFetchExtModels?.addEventListener('click', async () => {
    btnFetchExtModels.textContent = 'Fetching…';
    if (extFetchFeedback) {
      extFetchFeedback.className = 'feedback-line';
      extFetchFeedback.textContent = 'Fetching live model catalog & pricing…';
    }
    try {
      const res = await aura.fetchExternalModels(inputExtUrl.value, inputExtKey.value);
      if (res.ok && ((Array.isArray(res.detailed) && res.detailed.length) || (Array.isArray(res.models) && res.models.length))) {
        cachedExternalModels =
          Array.isArray(res.detailed) && res.detailed.length
            ? res.detailed
            : res.models.map((id) => ({ id, label: id, isFree: id.endsWith(':free'), promptPerM: null }));
        const shown = renderExternalModelDropdown();
        const freeCount = cachedExternalModels.filter((m) => m.isFree).length;
        if (extFetchFeedback) {
          extFetchFeedback.className = 'feedback-line ok';
          extFetchFeedback.textContent = `Loaded ${cachedExternalModels.length} models (${freeCount} Free, ${shown} shown) — pick from dropdown and click Use as Fast / Smart!`;
        }
        selectExtFetchedModel?.focus();
      } else {
        if (extFetchFeedback) {
          extFetchFeedback.className = 'feedback-line err';
          extFetchFeedback.textContent = `Fetch failed: ${res.error || 'No models returned'}`;
        }
      }
    } finally {
      btnFetchExtModels.textContent = 'Fetch Models';
    }
  });

  btnOpenMemoryFolder.addEventListener('click', () => void aura.openMemoryFolder());
  btnToggleAddMemory.addEventListener('click', () => {
    memoryAddForm.classList.toggle('hidden');
    if (!memoryAddForm.classList.contains('hidden')) inputMemTitle.focus();
  });
  btnCancelAddMemory.addEventListener('click', () => memoryAddForm.classList.add('hidden'));
  memoryAddForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = inputMemTitle.value.trim();
    const details = inputMemDetails.value.trim();
    if (!title) {
      inputMemTitle.focus();
      return;
    }
    await aura.upsertMemory({
      title,
      category: selectMemCategory.value,
      details: details || title,
    });
    inputMemTitle.value = '';
    inputMemDetails.value = '';
    memoryAddForm.classList.add('hidden');
    await refreshMemoryList();
    await refreshUserProfile();
  });

  async function openWizard(initialTab = 'connections') {
    settings = await aura.getSettings();
    selectMode.value = settings.mode;
    selectVoiceMode.value = settings.voiceInputMode || 'ptt';
    selectPauseTolerance.value = settings.pauseTolerance || 'normal';
    selectVoiceBrevity.value = settings.voiceBrevity || 'classic';
    checkMemoryInject.checked = settings.memoryAutoInject !== false;
    selectGeminiVoice.value = settings.geminiVoice || 'Charon';
    selectGeminiAccent.value = settings.geminiAccent || 'en-GB';
    inputPersona.value = settings.customPersona || '';
    selectAvatarStyle.value = settings.avatarStyle || 'mr-handy';
    selectAvatarSize.value = settings.avatarSize || 'medium';
    applyTheme(settings.theme || 'slate');
    applyAvatarAppearance(settings.avatarStyle, settings.avatarSize);
    rangeOpacity.value = String(settings.panelOpacity ?? 96);
    applyPanelOpacity(settings.panelOpacity ?? 96);
    rangeCollapse.value = String(settings.mediaAutoCollapseSec ?? 8);
    applyCollapseLabel(settings.mediaAutoCollapseSec ?? 8);
    checkStartup.checked = Boolean(settings.launchAtStartup);
    if (checkAutoUpdate) checkAutoUpdate.checked = settings.autoCheckUpdates !== false;
    if (checkAutoDownload) checkAutoDownload.checked = Boolean(settings.autoDownloadUpdates);
    checkSaveHistory.checked = settings.saveChatHistory !== false;
    checkMouseAbort.checked = settings.mouseGrabAbort !== false;
    checkQwenWeb.checked = settings.localQwenWebSearch !== false;
    checkSmartEye.checked = settings.smartEyeDiff !== false;
    checkActiveApp.checked = settings.activeAppContext !== false;
    checkWakeWord.checked = Boolean(settings.wakeWordEnabled);
    inputWakePhrase.value = settings.wakeWordPhrase || 'Hey Handy';
    const wakePct = Math.round((settings.wakeWordSensitivity ?? 0.84) * 100);
    if (rangeWakeSens) rangeWakeSens.value = String(wakePct);
    if (wakeSensVal) {
      const label = wakePct >= 88 ? 'Ultra-Strict' : wakePct >= 80 ? 'TV-Proof' : wakePct >= 72 ? 'Balanced' : 'Loose';
      wakeSensVal.textContent = `${wakePct}% — ${label}`;
    }
    selectExtProvider.value = settings.externalProvider || 'none';
    inputExtUrl.value = settings.externalBaseUrl || 'https://openrouter.ai/api/v1';
    if (inputExtFastModel) inputExtFastModel.value = settings.externalFastModel || 'openrouter/free';
    inputExtModel.value = settings.externalModel || 'anthropic/claude-sonnet-4';
    if (checkExtAutoRoute) checkExtAutoRoute.checked = settings.externalAutoRoute !== false;
    inputExtKey.value = '';
    inputExtKey.placeholder = settings.hasExternalApiKey
      ? `Saved (${settings.externalApiKeyMasked}) — paste new key to replace`
      : 'Paste OpenRouter (sk-or-...) or OpenAI (sk-...) key';
    inputSaveDir.value = settings.imageSaveDir || '';
    selectDeepModel.value = settings.deepThinkerModel || 'gemini-4-carbon';
    selectDesktopModel.value = settings.desktopAgentModel || 'gemini-4-neon';
    selectImgTier.value = settings.preferHighPrecisionImage ? 'pro' : 'fast';
    inputLmUrl.value = settings.lmStudioBaseUrl;
    inputLmModel.value = settings.lmStudioModel;
    selectAgApproval.value = settings.antigravityApproval;
    inputGeminiKey.value = '';
    inputGeminiKey.placeholder = settings.hasGeminiApiKey
      ? `Saved (${settings.geminiApiKeyMasked}) — paste new key to replace`
      : 'Paste Gemini Studio API key (AIza...)';
    keyFeedback.textContent = '';
    hotkeyFeedback.textContent = '';
    debugFeedback.textContent = '';
    selectWizardTab(initialTab);
    populateOfflineVoices();
    await populateMicDevices();
    await populateDisplays();
    await refreshHotkeyBadge();
    await refreshMemoryList();
    await refreshUserProfile();
    await refreshActivityLogs();
    renderVoiceRoutines();
    await setView('wizard');
    void runSystemScan();
  }

  btnRescan.addEventListener('click', () => void runSystemScan());
  btnOpenAiStudio.addEventListener('click', () =>
    void aura.openExternal('https://aistudio.google.com/app/api-keys')
  );
  document.getElementById('btn-start-lmserver').addEventListener('click', async () => {
    const detail = document.getElementById('detail-lmstudio');
    detail.textContent = 'Starting LM Studio local server…';
    const res = await aura.startLmStudioServer();
    detail.textContent = res.output;
    if (res.ok) void runSystemScan();
  });
  document.getElementById('btn-dl-lmstudio').addEventListener('click', () =>
    void aura.openExternal('https://lmstudio.ai/download')
  );
  document.getElementById('btn-open-lmstudio').addEventListener('click', async () => {
    if (lastScan?.lmStudio?.installPath) await aura.launchExe(lastScan.lmStudio.installPath);
    else await aura.openExternal('https://lmstudio.ai/download');
  });
  document.getElementById('btn-copy-qwen').addEventListener('click', async () => {
    await navigator.clipboard.writeText('qwen/qwen4-35b-a3b');
    document.getElementById('detail-lmstudio').textContent = 'Copied "qwen/qwen4-35b-a3b" — paste in LM Studio Discover!';
  });
  document.getElementById('btn-dl-handy').addEventListener('click', () =>
    void aura.openExternal('https://handy.computer/')
  );
  document.getElementById('btn-install-handy').addEventListener('click', async () => {
    const detail = document.getElementById('detail-handy');
    detail.textContent = 'Checking / installing Handy via winget…';
    const res = await aura.installHandy();
    const out = String(res.output || '');
    if (res.ok || /already installed|no available upgrade/i.test(out)) {
      detail.textContent = 'Handy is already installed and up to date ✓';
      void runSystemScan();
    } else {
      detail.textContent = `Install note: ${out.slice(0, 140)}`;
    }
  });
  document.getElementById('btn-install-wmcp').addEventListener('click', async () => {
    const detail = document.getElementById('detail-antigravity');
    detail.textContent = 'Installing windows-mcp…';
    const res = await aura.installWindowsMcp();
    detail.textContent = res.output;
    if (res.ok) void runSystemScan();
  });
  document.getElementById('btn-dl-wmcp').addEventListener('click', () =>
    void aura.openExternal('https://github.com/CursorTouch/Windows-MCP')
  );

  btnTestKey.addEventListener('click', async () => {
    keyFeedback.className = 'feedback-line';
    keyFeedback.textContent = 'Testing key against Gemini v1beta API…';
    const res = await aura.testGeminiKey(inputGeminiKey.value);
    keyFeedback.className = `feedback-line ${res.ok ? 'ok' : 'err'}`;
    keyFeedback.textContent = res.message;
  });

  btnSaveLaunch.addEventListener('click', async () => {
    if (testingMic) stopMicTest();
    const liveConfigChanged =
      selectVoiceMode.value !== settings.voiceInputMode ||
      selectPauseTolerance.value !== (settings.pauseTolerance || 'normal') ||
      selectVoiceBrevity.value !== (settings.voiceBrevity || 'classic') ||
      checkMemoryInject.checked !== (settings.memoryAutoInject !== false) ||
      selectGeminiVoice.value !== settings.geminiVoice ||
      selectGeminiAccent.value !== settings.geminiAccent ||
      inputPersona.value.trim() !== (settings.customPersona || '').trim();

    const patch = {
      setupCompleted: true,
      mode: selectMode.value,
      voiceInputMode: selectVoiceMode.value,
      pauseTolerance: selectPauseTolerance.value,
      voiceBrevity: selectVoiceBrevity.value,
      memoryAutoInject: checkMemoryInject.checked,
      micDeviceId: selectMicDevice.value,
      geminiVoice: selectGeminiVoice.value,
      geminiAccent: selectGeminiAccent.value,
      customPersona: inputPersona.value.trim(),
      avatarStyle: selectAvatarStyle.value,
      avatarSize: selectAvatarSize.value,
      theme: selectedTheme,
      panelOpacity: Number(rangeOpacity.value) || 96,
      mediaAutoCollapseSec: Number(rangeCollapse.value),
      launchAtStartup: checkStartup.checked,
      autoCheckUpdates: checkAutoUpdate ? checkAutoUpdate.checked : true,
      autoDownloadUpdates: checkAutoDownload ? checkAutoDownload.checked : false,
      saveChatHistory: checkSaveHistory.checked,
      mouseGrabAbort: checkMouseAbort.checked,
      localQwenWebSearch: checkQwenWeb.checked,
      smartEyeDiff: checkSmartEye.checked,
      activeAppContext: checkActiveApp.checked,
      wakeWordEnabled: checkWakeWord.checked,
      wakeWordPhrase: inputWakePhrase.value.trim() || 'Hey Handy',
      wakeWordSensitivity: (Number(rangeWakeSens?.value) || 84) / 100,
      externalProvider: selectExtProvider.value,
      externalBaseUrl: inputExtUrl.value.trim() || 'https://openrouter.ai/api/v1',
      externalFastModel: inputExtFastModel ? inputExtFastModel.value.trim() || 'openrouter/free' : 'openrouter/free',
      externalModel: inputExtModel.value.trim() || 'anthropic/claude-sonnet-4',
      externalAutoRoute: checkExtAutoRoute ? checkExtAutoRoute.checked : true,
      imageSaveDir: inputSaveDir.value.trim(),
      monitorMode: selectMonitorMode.value,
      deepThinkerModel: selectDeepModel.value,
      desktopAgentModel: selectDesktopModel.value,
      preferHighPrecisionImage: selectImgTier.value === 'pro',
      lmStudioBaseUrl: inputLmUrl.value.trim() || 'http://127.0.0.1:1234/v1',
      lmStudioModel: inputLmModel.value.trim() || 'qwen/qwen4-35b-a3b',
      offlineVoiceName: selectOfflineVoice.value,
      antigravityApproval: selectAgApproval.value,
    };
    if (inputGeminiKey.value.trim()) {
      patch.geminiApiKey = inputGeminiKey.value.trim();
    }
    if (inputExtKey.value.trim()) {
      patch.externalApiKey = inputExtKey.value.trim();
    }

    settings = await aura.updateSettings(patch);
    // Reconnect Live on next talk so new VAD / pause tolerance / voice / persona takes effect immediately
    if (liveConfigChanged && liveConnected) {
      await disconnectAllVoice();
    }

    audio.setDeviceId(settings.micDeviceId || '');
    audio.setHangoverMs(pauseToleranceToMs(settings.pauseTolerance));
    audio.setOfflineMode(settings.mode !== 'gemini-live');
    audio.setPttMode(settings.voiceInputMode !== 'handsfree');
    if (settings.voiceInputMode === 'ptt') audio.setPttGate(false);
    applyTheme(settings.theme);
    applyAvatarAppearance(settings.avatarStyle, settings.avatarSize);
    applyPanelOpacity(settings.panelOpacity);
    await refreshHotkeyBadge();
    refreshModeBadges();
    await setView('orb');
    const hk = formatHotkeyLabel(hotkeyInfo.shortcut || settings.pttHotkey);
    showStatus(settings.voiceInputMode === 'ptt' ? `At your service • Hold ${hk}` : 'AUTO • Click Mic');
  });

  btnWizardClose.addEventListener('click', () => {
    if (testingMic) stopMicTest();
    void setView('orb');
  });
  btnQuit.addEventListener('click', () => void aura.quitApp());

  // ==================== MAIN PROCESS EVENT LISTENERS ====================
  aura.onMetric((m) => {
    if (m.type === 'audio-in-sec') metrics.audioInSec += m.amount;
    else if (m.type === 'audio-out-sec') metrics.audioOutSec += m.amount;
    else if (m.type === 'image') metrics.images += m.amount;
    else if (m.type === 'search') metrics.searches += m.amount;
    else if (m.type === 'deep-think') metrics.deepThinks += m.amount;
    else if (m.type === 'qwen') metrics.localQwenCalls += m.amount;
    else if (m.type === 'pc-task') metrics.pcTasks += m.amount;
    renderMetrics();
  });

  aura.onState((state) => {
    const micMutedInCurrentMode =
      (settings.voiceInputMode === 'ptt' && !pttRecording) ||
      (settings.voiceInputMode === 'handsfree' && !autoMicActive && !offlineAutoActive);
    if (state === 'listening' && micMutedInCurrentMode) {
      if (!audio.isSpeakingOutput()) {
        setSpeakingButtons(false);
        orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
        orbStatusPill.classList.add('hidden');
        orbStatusPill.classList.remove('listening-live');
        panelSubtitle.textContent = 'Click robot to minimize • Esc stops voice';
      }
      return;
    }
    if (state !== 'speaking' && !audio.isSpeakingOutput()) {
      setSpeakingButtons(false);
    }
    orb.setState(state);
    if (state === 'speaking') {
      setSpeakingButtons(true);
      showStatus('Speaking… (click ■ or Esc to stop)', 0);
    } else if (state === 'idle' && !pttRecording && !offlineAutoActive) {
      orbStatusPill.classList.remove('listening-live');
      clearTimeout(statusClearTimer);
      statusClearTimer = setTimeout(() => {
        const autoOn =
          (settings.mode === 'gemini-live' && autoMicActive) ||
          (settings.mode !== 'gemini-live' && offlineAutoActive);
        if (!pttRecording && !autoOn && (orb.state === 'idle' || orb.state === 'offline')) {
          orbStatusPill.classList.add('hidden');
        }
      }, 2400);
    }
  });

  aura.onStatus((msg) => showStatus(msg));
  aura.onError((msg) => {
    showStatus(msg, 6000);
    appendChat({ role: 'system', text: msg, source: 'Error' });
  });

  aura.onDisconnected((info) => {
    liveConnected = false;
    autoMicActive = false;
    pttDesired = false;
    pttRecording = false;
    audio.setPttGate(false);
    audio.stopMic();
    stopContinuousEye();
    orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
    refreshModeBadges();
    aura.wakeSetPaused(false);
    if (info?.isIdleTimeout) {
      const hk = formatHotkeyLabel(hotkeyInfo.shortcut || settings.pttHotkey);
      showStatus(`Standing by • Hold ${hk} to talk`, 4000);
    } else if (info?.reason || info?.code) {
      const why = `Disconnected${info.code ? ` (code ${info.code})` : ''}: ${info.reason || 'connection closed'}`;
      showStatus(why, 5000);
      appendChat({ role: 'system', text: why, source: 'Connection' });
    }
  });

  aura.onSettingsUpdated((updated) => {
    settings = updated;
    refreshModeBadges();
  });

  aura.onTaskCompletedOffline(async ({ summary }) => {
    showStatus('PC Task Completed!', 6000);
    if (settings.mode === 'gemini-live' && settings.hasGeminiApiKey) {
      try {
        const ok = await ensureGeminiLiveConnected();
        if (ok === true) {
          await aura.liveSendText(
            `Briefly tell the user out loud in your British butler voice that their background PC task just finished: ${summary}`,
            { silent: true }
          );
          return;
        }
      } catch {
        // fallback
      }
    }
    audio.speakOffline(`Task finished. ${summary}`, settings.offlineVoiceName);
  });

  aura.onAudioOut((pcm24k) => audio.playPcm24k(pcm24k));
  aura.onInterrupted(() => {
    audio.interrupt();
    setSpeakingButtons(false);
  });
  aura.onChat((entry) => {
    interimBar.classList.add('hidden');
    appendChat(entry);
  });
  aura.onInterimTranscript((entry) => {
    interimBar.textContent = `${entry.role === 'user' ? 'You' : 'Mr. Handy'}: ${entry.text}`;
    interimBar.classList.remove('hidden');
    if (entry.role === 'user' && entry.text && entry.text.trim()) {
      const clean = entry.text.trim();
      const snippet = clean.length > 54 ? `…${clean.slice(-53)}` : clean;
      showStatus(`Heard: "${snippet}"`, 3200, { listening: pttRecording });
    }
  });
  aura.onVisual((payload) => void showVisualPopCard(payload));
  aura.onApprovalRequest(async (req) => {
    currentApprovalId = req.id;
    approvalTask.textContent = `[${req.complexity.toUpperCase()}] ${req.task}`;
    approvalBanner.classList.remove('hidden');
    await setView('panel');
  });
  aura.onOpenView((mode) => {
    if (mode === 'wizard') void openWizard();
    else void setView(mode);
  });

  aura.onPcActive((active) => {
    pcActiveBar.classList.toggle('hidden', !active);
  });

  aura.onAgentsUpdated((list) => renderAgentsList(list));
  aura.onMemoryUpdated(() => {
    void refreshMemoryList();
    void refreshUserProfile();
  });

  aura.onAgentCompleted(async ({ agent, summary }) => {
    showStatus(`Agent finished: ${agent.title}`, 5500);
    if (settings.mode === 'gemini-live' && settings.hasGeminiApiKey && liveConnected) {
      try {
        await aura.liveSendText(
          `Briefly announce aloud in your British butler voice that your background ${agent.kind} agent "${agent.title}" just finished: ${summary.slice(0, 320)}`,
          { silent: true }
        );
        return;
      } catch {
        // fallback below
      }
    }
    audio.speakOffline(`${agent.title}. ${summary.slice(0, 220)}`, settings.offlineVoiceName);
  });

  aura.onWakeTriggered(async ({ phrase }) => {
    if (pttRecording) return;
    aura.wakeSetPaused(true);
    audio.interrupt();
    audio.playCue('start');
    orb.triggerFunEmote();
    // Immediate visual registration BEFORE waiting on any network connection!
    orb.setState('listening');
    btnMic.classList.add('recording');
    btnPanelMic.classList.add('recording');
    btnPanelMic.textContent = '● Sleep Mic';
    wakeSessionActive = true;
    showStatus(`● Heard “${phrase}” — waking…`, 0, { listening: true });

    if (settings.mode !== 'gemini-live') {
      if (!offlineAutoActive) {
        await toggleAutoHandsFree();
      }
      if (!offlineAutoActive) {
        wakeSessionActive = false;
        btnMic.classList.remove('recording');
        btnPanelMic.classList.remove('recording');
        aura.wakeSetPaused(false);
        return;
      }
      const modeTag = settings.mode === 'external-api' ? 'EXTERNAL' : 'LOCAL';
      btnMic.classList.add('recording');
      btnPanelMic.classList.add('recording');
      btnPanelMic.textContent = '● Sleep Mic';
      showStatus(`● LISTENING ${modeTag} (auto-sleeps after reply)`, 0, { listening: true });
      scheduleWakeAutoSleep(12000);
    } else {
      // Online Gemini Live: if currently connected in PTT mode, reconnect in hands-free VAD mode so voice streams!
      if (settings.voiceInputMode !== 'handsfree') {
        wakePriorVoiceMode = settings.voiceInputMode;
        if (liveConnected) {
          await aura.liveDisconnect();
          liveConnected = false;
        }
        settings = await aura.updateSettings({ voiceInputMode: 'handsfree' });
        audio.setPttMode(false);
        refreshModeBadges();
      }
      if (!liveConnected || !autoMicActive) {
        await toggleAutoHandsFree();
      } else {
        orb.setState('listening');
      }
      // Check if toggleAutoHandsFree succeeded either in Online OR via automatic failover to External/Local!
      const activeNow =
        (settings.mode === 'gemini-live' && liveConnected && autoMicActive) ||
        (settings.mode !== 'gemini-live' && offlineAutoActive);
      if (!activeNow) {
        wakeSessionActive = false;
        btnMic.classList.remove('recording');
        btnPanelMic.classList.remove('recording');
        aura.wakeSetPaused(false);
        return;
      }
      const modeTag =
        settings.mode === 'gemini-live'
          ? 'ONLINE'
          : settings.mode === 'external-api'
            ? 'EXTERNAL'
            : 'LOCAL';
      btnMic.classList.add('recording');
      btnPanelMic.classList.add('recording');
      btnPanelMic.textContent = '● Sleep Mic';
      showStatus(`● LISTENING ${modeTag} (auto-sleeps after reply)`, 0, { listening: true });
      scheduleWakeAutoSleep(12000);
    }
  });

  aura.onUpdateAvailable((info) => {
    if (!info?.latestVersion) return;
    pendingUpdateInfo = info;
    if (updateState !== 'downloading' && updateState !== 'ready') {
      updateState = 'available';
    }
    applyUpdateUiState();
    showStatus(`Update v${info.latestVersion} available — click Update Now`, 6500);
  });

  if (typeof aura.onUpdateProgress === 'function') {
    aura.onUpdateProgress((p) => {
      if (!p) return;
      if (p.stage === 'downloading') {
        updateState = 'downloading';
        const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
        const mbTxt =
          p.downloadedMb && p.totalMb ? ` (${p.downloadedMb}/${p.totalMb} MB)` : '';
        btnCheckUpdate.textContent = `Downloading ${pct}%…`;
        if (updateBannerText) {
          updateBannerText.textContent = `Downloading v${p.version || ''}… ${pct}%${mbTxt}`;
        }
        if (updateProgressFill) updateProgressFill.style.width = `${pct}%`;
        updateProgressWrap?.classList.remove('hidden');
        if (debugFeedback) {
          debugFeedback.className = 'feedback-line';
          debugFeedback.textContent = `Downloading v${p.version || ''}… ${pct}%${mbTxt}`;
        }
      } else if (p.stage === 'ready') {
        updateState = 'ready';
        applyUpdateUiState();
        showStatus(`Update v${p.version || ''} ready — click Restart & Install!`, 7000);
      } else if (p.stage === 'error') {
        updateState = pendingUpdateInfo ? 'available' : 'idle';
        applyUpdateUiState();
        showStatus(`Update failed: ${p.error || 'error'}`, 5500);
      }
    });
  }

  // Pause local wake-word only while Mr. Handy is actively speaking or holding open a live hands-free mic.
  // In Online PTT mode, idle liveConnected sessions keep the mic gated off, so wake-word stays armed!
  let origSetSpeakingButtons = setSpeakingButtons;
  setSpeakingButtons = function (speaking) {
    origSetSpeakingButtons(speaking);
    if (settings.wakeWordEnabled) {
      const handsFreeOpen = offlineAutoActive || wakeSessionActive || autoMicActive;
      aura.wakeSetPaused(Boolean(speaking) || pttRecording || handsFreeOpen);
    }
  };

  // ==================== LIVE COUNTDOWN TIMER CHIP & ALARM ====================
  function formatClockMMSS(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  let activeTimerId = '';
  orbTimerChip?.addEventListener('click', async () => {
    if (!activeTimerId) return;
    await aura.cancelTimer(activeTimerId);
    showStatus('Timer cancelled', 2200);
  });

  if (typeof aura.onTimersUpdated === 'function') {
    aura.onTimersUpdated((timers) => {
      if (!orbTimerChip) return;
      const list = Array.isArray(timers) ? timers : [];
      if (!list.length) {
        activeTimerId = '';
        orbTimerChip.classList.add('hidden');
        return;
      }
      const next = list[0];
      activeTimerId = next.id || '';
      const extra = list.length > 1 ? ` (+${list.length - 1})` : '';
      orbTimerChip.textContent = `⏱ ${next.label} ${formatClockMMSS(next.remainingSec)}${extra} ✕`;
      orbTimerChip.classList.remove('hidden');
    });
  }

  if (typeof aura.onTimerDone === 'function') {
    aura.onTimerDone((info) => {
      const label = info?.label || 'Timer';
      const msg = `Time's up, sir! Your ${label} timer is finished.`;
      audio.playCue('start');
      setTimeout(() => audio.playCue('start'), 180);
      orb.triggerFunEmote();
      showStatus(`⏰ ${label} finished!`, 8000);
      appendChat({ role: 'assistant', text: `⏰ ${msg}`, source: 'Timer Alarm ($0)' });
      audio.speakOffline(msg, settings.offlineVoiceName);
    });
  }

  // Load persisted background agents & memory pending count on boot
  renderAgentsList(await aura.listAgents());
  void refreshMemoryList();

  // Boot into initial view
  refreshModeBadges();
  if (!settings.setupCompleted) {
    await openWizard();
  } else {
    await setView('orb');
    const hk = formatHotkeyLabel(hotkeyInfo.shortcut || settings.pttHotkey);
    showStatus(settings.voiceInputMode === 'ptt' ? `At your service • Hold ${hk}` : 'AUTO • Click Mic');
  }
})();
