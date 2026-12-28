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
  const orbDropRing = document.getElementById('orb-drop-ring');
  const orbBadge = document.getElementById('orb-badge');
  const wizardVersion = document.getElementById('wizard-version');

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
  const deepThinkBar = document.getElementById('deep-think-bar');
  const deepThinkBarText = document.getElementById('deep-think-bar-text');
  const btnAnswerNow = document.getElementById('btn-answer-now');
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
  const inputExtDesktopModel = document.getElementById('input-ext-desktop-model');
  const inputExtVisionModel = document.getElementById('input-ext-vision-model');
  const inputExtSearchModel = document.getElementById('input-ext-search-model');
  const inputExtImageModel = document.getElementById('input-ext-image-model');
  const checkUiaFirst = document.getElementById('check-uia-first');
  const checkLearnedSkills = document.getElementById('check-learned-skills');
  const packMediaAudio = document.getElementById('pack-media-audio');
  const packTimersAlarms = document.getElementById('pack-timers-alarms');
  const packAppsWindows = document.getElementById('pack-apps-windows');
  const packFilesStorage = document.getElementById('pack-files-storage');
  const packUiAutomation = document.getElementById('pack-ui-automation');
  const packWebSearch = document.getElementById('pack-web-search');
  const packCompanionBridge = document.getElementById('pack-companion-bridge');
  const inputSkillResearchTopic = document.getElementById('input-skill-research-topic');
  const btnSkillResearch = document.getElementById('btn-skill-research');
  const learnedSkillsListEl = document.getElementById('learned-skills-list');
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
  const selectOfflineTtsEngine = document.getElementById('select-offline-tts-engine');
  const checkAutoSpeakTyped = document.getElementById('check-auto-speak-typed');
  const piperVoiceStatus = document.getElementById('piper-voice-status');
  const piperVoiceDetail = document.getElementById('piper-voice-detail');
  const btnDownloadPiper = document.getElementById('btn-download-piper');
  const piperProgressWrap = document.getElementById('piper-progress-wrap');
  const piperProgressFill = document.getElementById('piper-progress-fill');
  const mcpServersList = document.getElementById('mcp-servers-list');
  const mcpPresetGallery = document.getElementById('mcp-preset-gallery');
  const mcpGalleryCats = document.getElementById('mcp-gallery-cats');
  const mcpDetectedSummary = document.getElementById('mcp-detected-summary');
  const mcpSetupGuideBox = document.getElementById('mcp-setup-guide-box');
  const inputMcpName = document.getElementById('input-mcp-name');
  const selectMcpTransport = document.getElementById('select-mcp-transport');
  const mcpStdioCmdWrap = document.getElementById('mcp-stdio-cmd-wrap');
  const mcpStdioArgsWrap = document.getElementById('mcp-stdio-args-wrap');
  const mcpHttpUrlWrap = document.getElementById('mcp-http-url-wrap');
  const mcpHttpTokenWrap = document.getElementById('mcp-http-token-wrap');
  const inputMcpCmd = document.getElementById('input-mcp-cmd');
  const inputMcpArgs = document.getElementById('input-mcp-args');
  const inputMcpUrl = document.getElementById('input-mcp-url');
  const inputMcpBearer = document.getElementById('input-mcp-bearer');
  const mcpEnvFieldsWrap = document.getElementById('mcp-env-fields');
  const inputMcpEnv = document.getElementById('input-mcp-env');
  const checkMcpReadOnly = document.getElementById('check-mcp-readonly');
  const btnAddMcp = document.getElementById('btn-add-mcp');
  const btnMcpScan = document.getElementById('btn-mcp-scan');
  const btnMcpReconnect = document.getElementById('btn-mcp-reconnect');
  const btnGuideOpenMcp = document.getElementById('btn-guide-open-mcp');
  const mcpFeedback = document.getElementById('mcp-feedback');
  const statusAndroid = document.getElementById('status-android');
  const detailAndroid = document.getElementById('detail-android');
  const btnAndroidToggle = document.getElementById('btn-android-toggle');
  const btnAndroidRefresh = document.getElementById('btn-android-refresh');
  const inputAndroidAddr = document.getElementById('input-android-addr');
  const inputAndroidCode = document.getElementById('input-android-code');
  const btnAndroidConnect = document.getElementById('btn-android-connect');
  const androidFeedback = document.getElementById('android-feedback');
  const statusCompanion = document.getElementById('status-companion');
  const detailCompanion = document.getElementById('detail-companion');
  const btnCompanionToggle = document.getElementById('btn-companion-toggle');
  const btnCompanionPair = document.getElementById('btn-companion-pair');
  const btnCompanionTunnel = document.getElementById('btn-companion-tunnel');
  const checkCompanionShareKeys = document.getElementById('check-companion-share-keys');
  const companionPairQr = document.getElementById('companion-pair-qr');
  const inputCfHostname = document.getElementById('input-cf-hostname');
  const inputCfToken = document.getElementById('input-cf-token');
  const btnSaveCfTunnel = document.getElementById('btn-save-cf-tunnel');
  const chatAttachBar = document.getElementById('chat-attach-bar');
  const chatAttachName = document.getElementById('chat-attach-name');
  const btnChatAttach = document.getElementById('btn-chat-attach');
  const btnAttachSendPhone = document.getElementById('btn-attach-send-phone');
  const btnAttachClear = document.getElementById('btn-attach-clear');
  let pendingChatAttachment = null;
  const companionPairBox = document.getElementById('companion-pair-box');
  const companionPairText = document.getElementById('companion-pair-text');
  const companionDevicesList = document.getElementById('companion-devices-list');
  const companionFeedback = document.getElementById('companion-feedback');
  const cmdPalette = document.getElementById('cmd-palette');
  const cmdPaletteInput = document.getElementById('cmd-palette-input');
  const cmdPaletteList = document.getElementById('cmd-palette-list');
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
  const checkFocusSafe = document.getElementById('check-focus-safe');
  const inputSaveDir = document.getElementById('input-save-dir');
  const btnBrowseFolder = document.getElementById('btn-browse-folder');
  const selectMonitorMode = document.getElementById('select-monitor-mode');
  const selectIntelligencePreset = document.getElementById('select-intelligence-preset');
  const inputExtBalancedModel = document.getElementById('input-ext-balanced-model');
  const mcpManualAccordion = document.getElementById('mcp-manual-accordion');
  const selectDeepModel = document.getElementById('select-deep-model');
  const selectDesktopModel = document.getElementById('select-desktop-model');
  const selectImgTier = document.getElementById('select-img-tier');
  const inputLmUrl = document.getElementById('input-lm-url');
  const inputLmFastModel = document.getElementById('input-lm-fast-model');
  const inputLmModel = document.getElementById('input-lm-model');
  const selectAgApproval = document.getElementById('select-ag-approval');
  const btnSaveLaunch = document.getElementById('btn-save-launch');
  const btnQuit = document.getElementById('btn-quit');

  // App state
  let settings = await aura.getSettings();
  let hotkeyInfo = await aura.getHotkeyStatus();
  if (wizardVersion && typeof aura.getAppVersion === 'function') {
    aura.getAppVersion().then((v) => {
      if (v) wizardVersion.textContent = `v${v}`;
    }).catch(() => {});
  }
  let lastScan = null;
  let currentView = settings.setupCompleted ? 'orb' : 'wizard';
  let currentWizardTab = 'connections';
  let lastOrbExtraHeight = -1;
  let wakeTriggerInFlight = false;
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
          syncOrbExtraHeight();
          panelSubtitle.textContent = 'Click robot to minimize • Esc stops voice';
        }
      }
    },
  });
  audio.setVadThreshold(settings.vadSensitivity);
  audio.setHangoverMs(pauseToleranceToMs(settings.pauseTolerance));
  audio.setPttMode(settings.voiceInputMode !== 'handsfree');
  audio.setOfflineMode(settings.mode !== 'gemini-live');
  audio.setDeviceId(settings.micDeviceId || '');

  function syncOrbExtraHeight() {
    if (typeof aura.setOrbExtraHeight !== 'function') return;
    let extra = 0;
    if (orbStatusPill && !orbStatusPill.classList.contains('hidden')) extra += 42;
    if (orbTicker && !orbTicker.classList.contains('hidden')) extra += 30;
    if (orbTimerChip && !orbTimerChip.classList.contains('hidden')) extra += 30;
    if (orbDropRing && !orbDropRing.classList.contains('hidden')) extra += 30;
    if (extra !== lastOrbExtraHeight) {
      lastOrbExtraHeight = extra;
      aura.setOrbExtraHeight(extra);
    }
  }

  function syncOrbAnimationState() {
    if (document.hidden || currentView === 'wizard' || currentView === 'media') {
      orb.pause();
    } else {
      orb.resume();
    }
  }
  document.addEventListener('visibilitychange', syncOrbAnimationState);

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      return true;
    } catch {
      return false;
    }
  }

  function speakOfflineWithUi(text, onDone) {
    setSpeakingButtons(true);
    orb.setState('speaking');
    audio.speakOffline(
      text,
      settings.offlineVoiceName,
      () => {
        setSpeakingButtons(false);
        if (typeof onDone === 'function') {
          onDone();
        } else {
          const autoOn =
            (settings.mode === 'gemini-live' && autoMicActive) ||
            (settings.mode !== 'gemini-live' && offlineAutoActive);
          orb.setState(autoOn ? 'listening' : settings.mode === 'offline-local' ? 'offline' : 'idle');
          if (!autoOn) {
            orbStatusPill.classList.add('hidden');
            syncOrbExtraHeight();
          }
        }
      },
      settings.offlineTtsEngine || 'auto'
    );
  }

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
    if (currentView === 'media' && mode !== 'media') {
      stopMediaTimer();
      mediaBody.querySelectorAll('video').forEach((v) => {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {
          // ignore
        }
      });
    }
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

    syncOrbAnimationState();
    if (mode !== 'orb') {
      setOrbClickThrough(false, true);
    }
    await aura.setViewMode(mode);
    if (mode === 'orb') {
      orbClickThroughActive = null;
      lastOrbExtraHeight = -1;
      syncOrbExtraHeight();
      setOrbClickThrough(true);
    }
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
    syncOrbExtraHeight();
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
          syncOrbExtraHeight();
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

    const emptyHintEl = document.getElementById('chat-empty-hint');
    if (emptyHintEl) {
      const engine = isOffline
        ? 'Local Qwen4 ($0)'
        : isExternal
          ? `External (${settings.externalModel || 'OpenRouter/OpenAI'})`
          : 'Online Gemini Live';
      emptyHintEl.innerHTML = isPtt
        ? `<strong>Mr. Handy (${escapeHtml(engine)})</strong> • Hold <strong>${escapeHtml(hk)}</strong> from any app to speak; release to send. Press <strong>Esc</strong> to silence or <strong>Ctrl+K</strong> for Quick Palette.`
        : `<strong>Mr. Handy (${escapeHtml(engine)})</strong> • Hands-Free <strong>AUTO</strong> mode active. Click <strong>Start Auto</strong> to converse freely.`;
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
    let accumDx = 0;
    let accumDy = 0;
    let dragRaf = null;

    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button, input, select, textarea')) return;
      dragging = true;
      if (el === orbWrapper) {
        orbWindowDragging = true;
        setOrbClickThrough(false);
      }
      moved = false;
      lastX = e.screenX;
      lastY = e.screenY;
      accumDx = 0;
      accumDy = 0;
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.screenX - lastX;
      const dy = e.screenY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
      if (moved) {
        if (el === orbWrapper && typeof orb.setDragVelocity === 'function') {
          orb.setDragVelocity(dx, dy);
        }
        accumDx += dx;
        accumDy += dy;
        lastX = e.screenX;
        lastY = e.screenY;
        if (dragRaf === null) {
          dragRaf = requestAnimationFrame(() => {
            dragRaf = null;
            if (accumDx !== 0 || accumDy !== 0) {
              aura.moveWindowBy(accumDx, accumDy);
              accumDx = 0;
              accumDy = 0;
            }
          });
        }
      }
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      if (el === orbWrapper) orbWindowDragging = false;
      if (dragRaf !== null) {
        cancelAnimationFrame(dragRaf);
        dragRaf = null;
      }
      if (accumDx !== 0 || accumDy !== 0) {
        aura.moveWindowBy(accumDx, accumDy);
        accumDx = 0;
        accumDy = 0;
      }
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
    const autoOn =
      (settings.mode === 'gemini-live' && autoMicActive) ||
      (settings.mode !== 'gemini-live' && offlineAutoActive);
    orb.setState(autoOn ? 'listening' : settings.mode === 'offline-local' ? 'offline' : 'idle');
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

  // Smart transparent click-through & scroll-through in compact Orb mode so empty space around Mr. Handy
  // never eats mouse clicks or scroll wheel events on underlying apps/browsers!
  let orbClickThroughActive = null;
  let orbWindowDragging = false;
  let orbFileDragging = false;
  let orbNearHideTimer = null;

  function setOrbClickThrough(ignore, force = false) {
    const next = currentView === 'orb' && Boolean(ignore) && !orbWindowDragging && !orbFileDragging;
    if (!force && next === orbClickThroughActive) return;
    orbClickThroughActive = next;
    if (typeof aura.setIgnoreMouseEvents === 'function') {
      aura.setIgnoreMouseEvents(next);
    }
  }

  function isPointOverVisibleOrbUi(x, y) {
    if (currentView !== 'orb') return true;
    const hitRect = (el, pad = 6) => {
      if (!el || el.classList.contains('hidden')) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    };
    // Circular hit test on Mr. Handy himself so even the 4 transparent corners pass clicks/scrolls through
    if (orbWrapper) {
      const r = orbWrapper.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const radius = Math.max(r.width, r.height) * 0.56;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= radius * radius) return true;
    }
    const controls = orbStage?.querySelector('.orb-controls');
    const quickMenu = document.getElementById('orb-quick-menu');
    const controlsVisible = Boolean(
      orbStage?.classList.contains('orb-near') || orbStage?.classList.contains('controls-pinned')
    );
    if (hitRect(quickMenu, 8)) return true;
    if (controlsVisible) {
      if (hitRect(controls, 12)) return true;
      // Seamless vertical corridor from Mr. Handy down through badge to the controls bar
      if (orbWrapper && controls) {
        const wr = orbWrapper.getBoundingClientRect();
        const cr = controls.getBoundingClientRect();
        const left = Math.min(wr.left, cr.left) - 12;
        const right = Math.max(wr.right, cr.right) + 12;
        const top = wr.top - 6;
        const bottom = cr.bottom + 12;
        if (x >= left && x <= right && y >= top && y <= bottom) return true;
      }
    }
    if (hitRect(orbBadge, 6)) return true;
    if (hitRect(orbStatusPill, 4)) return true;
    if (hitRect(orbTimerChip, 4)) return true;
    if (hitRect(orbTicker, 4)) return true;
    return false;
  }

  function updateOrbProximityAt(x, y, insideWindow = true) {
    if (currentView !== 'orb') return;
    const quickMenu = document.getElementById('orb-quick-menu');
    const quickMenuOpen = Boolean(quickMenu && !quickMenu.classList.contains('hidden'));

    if (!insideWindow && !orbWindowDragging && !quickMenuOpen) {
      if (!orbNearHideTimer && orbStage?.classList.contains('orb-near')) {
        orbNearHideTimer = setTimeout(() => {
          orbNearHideTimer = null;
          orbStage?.classList.remove('orb-near');
          if (typeof orb.setLookTarget === 'function') orb.setLookTarget(0, 0);
          if (currentView === 'orb' && !orbWindowDragging) setOrbClickThrough(true);
        }, 240);
      }
      if (!orbStage?.classList.contains('orb-near')) {
        if (typeof orb.setLookTarget === 'function') orb.setLookTarget(0, 0);
        setOrbClickThrough(true);
      }
      return;
    }

    if (orbWrapper) {
      const r = orbWrapper.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dist = Math.hypot(x - cx, y - cy);
      const controls = orbStage?.querySelector('.orb-controls');
      const cr = controls ? controls.getBoundingClientRect() : null;
      const wasNear = Boolean(orbStage?.classList.contains('orb-near'));

      // Expanded corridor when bar is already open so lowering cursor onto Mic/Eye/Settings NEVER flickers!
      let inExpandedCorridor = false;
      if (wasNear && cr && cr.width > 0) {
        const left = Math.min(r.left, cr.left) - 16;
        const right = Math.max(r.right, cr.right) + 16;
        const top = r.top - 10;
        const bottom = cr.bottom + 14;
        inExpandedCorridor = x >= left && x <= right && y >= top && y <= bottom;
      }

      const nearOrb =
        dist <= Math.max(76, Math.max(r.width, r.height) * 0.6) ||
        inExpandedCorridor ||
        quickMenuOpen ||
        orbWindowDragging;

      if (nearOrb) {
        if (orbNearHideTimer) {
          clearTimeout(orbNearHideTimer);
          orbNearHideTimer = null;
        }
        orbStage?.classList.add('orb-near');
      } else if (wasNear && !orbNearHideTimer) {
        orbNearHideTimer = setTimeout(() => {
          orbNearHideTimer = null;
          orbStage?.classList.remove('orb-near');
          if (currentView === 'orb' && !orbWindowDragging) {
            setOrbClickThrough(!isPointOverVisibleOrbUi(x, y));
          }
        }, 260);
      }

      if (typeof orb.setLookTarget === 'function') {
        const nx = (x - cx) / Math.max(60, r.width * 0.75);
        const ny = (y - cy) / Math.max(60, r.height * 0.75);
        orb.setLookTarget(nx, ny);
      }
    }

    setOrbClickThrough(!isPointOverVisibleOrbUi(x, y));
  }

  window.addEventListener('mousemove', (e) => {
    updateOrbProximityAt(e.clientX, e.clientY, true);
  });
  if (typeof aura.onOrbCursor === 'function') {
    aura.onOrbCursor(({ relX, relY, inside }) => {
      updateOrbProximityAt(relX, relY, inside);
    });
  }
  document.addEventListener('mouseleave', () => {
    if (currentView !== 'orb' || orbWindowDragging) return;
    updateOrbProximityAt(-999, -999, false);
  });
  window.addEventListener('dragenter', () => {
    if (currentView === 'orb') {
      orbFileDragging = true;
      setOrbClickThrough(false);
    }
  });
  window.addEventListener('drop', () => {
    orbFileDragging = false;
  });
  window.addEventListener('dragend', () => {
    orbFileDragging = false;
  });

  // Left-clicking Mr. Handy ALWAYS opens Chat History (even while speaking!)
  attachWindowDrag(orbWrapper, {
    onClick: () => {
      orb.triggerFunEmote();
      void setView('panel');
    },
  });

  // Right-click Mr. Handy opens the 1-Click Quick-Switcher popover (includes Mode, Voice, Eye, Spotlight & Butler Emote!)
  const orbQuickMenu = document.getElementById('orb-quick-menu');
  const qmModeVal = document.getElementById('qm-mode-val');
  const qmVoiceVal = document.getElementById('qm-voice-val');
  const qmEyeVal = document.getElementById('qm-eye-val');

  function closeOrbQuickMenu() {
    if (!orbQuickMenu) return;
    orbQuickMenu.classList.add('hidden');
    orbStage?.classList.remove('controls-pinned');
  }

  function openOrbQuickMenu() {
    if (!orbQuickMenu) return;
    if (qmModeVal) {
      qmModeVal.textContent = settings.mode === 'gemini-live' ? 'Gemini' : settings.mode === 'external-api' ? 'External' : 'Local $0';
    }
    if (qmVoiceVal) {
      qmVoiceVal.textContent = settings.voiceInputMode === 'handsfree' ? 'AUTO' : 'PTT';
    }
    if (qmEyeVal) {
      qmEyeVal.textContent = continuousEye ? 'On' : 'Off';
    }
    orbQuickMenu.classList.remove('hidden');
    orbStage?.classList.add('controls-pinned');
    setOrbClickThrough(false);
  }

  orbQuickMenu?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qm]');
    if (!btn) return;
    e.stopPropagation();
    const act = btn.getAttribute('data-qm');
    closeOrbQuickMenu();
    if (act === 'mode') void toggleMode();
    else if (act === 'voice') void toggleVoiceInputMode();
    else if (act === 'eye') void toggleContinuousEye();
    else if (act === 'spotlight') openCommandPalette();
    else if (act === 'workshop') void aura.warRoomOpen();
    else if (act === 'emote') playFunButlerEmote({ withChime: true, showQuip: true });
    else if (act === 'settings') void openWizard('connections');
  });

  window.addEventListener('mousedown', (e) => {
    if (orbQuickMenu && !orbQuickMenu.classList.contains('hidden') && !orbQuickMenu.contains(e.target)) {
      closeOrbQuickMenu();
    }
  });

  orbWrapper.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (orbQuickMenu && !orbQuickMenu.classList.contains('hidden')) {
      closeOrbQuickMenu();
    } else {
      openOrbQuickMenu();
    }
  });

  document.querySelectorAll('.drag-handle').forEach((handle) => attachWindowDrag(handle));

  // Press Escape anytime while focused to close Command Palette, stop speech, OR sleep an active wake-word session
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || recordingHotkey) return;
    if (cmdPalette && !cmdPalette.classList.contains('hidden')) {
      closeCommandPalette();
      return;
    }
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
    let accumDw = 0;
    let accumDh = 0;
    let resizeRaf = null;
    const dir = handle.dataset.resize;

    handle.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      resizing = true;
      lastX = e.screenX;
      lastY = e.screenY;
      accumDw = 0;
      accumDh = 0;
    });

    window.addEventListener('mousemove', (e) => {
      if (!resizing) return;
      const dx = e.screenX - lastX;
      const dy = e.screenY - lastY;
      lastX = e.screenX;
      lastY = e.screenY;
      accumDw += dir === 'e' || dir === 'se' ? dx : 0;
      accumDh += dir === 's' || dir === 'se' ? dy : 0;
      if (resizeRaf === null && (accumDw !== 0 || accumDh !== 0)) {
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          if (accumDw !== 0 || accumDh !== 0) {
            aura.resizeWindowBy(accumDw, accumDh);
            accumDw = 0;
            accumDh = 0;
          }
        });
      }
    });

    window.addEventListener('mouseup', () => {
      if (!resizing) return;
      resizing = false;
      if (resizeRaf !== null) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = null;
      }
      if (accumDw !== 0 || accumDh !== 0) {
        aura.resizeWindowBy(accumDw, accumDh);
        accumDw = 0;
        accumDh = 0;
      }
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
    // Tokenize inline `code` first so asterisks/underscores inside code aren't italicized!
    const tokens = [];
    const withTokens = escapedLine.replace(/`([^`]+)`/g, (_m, code) => {
      const idx = tokens.push(`<code>${code}</code>`) - 1;
      return `\u0000CODE${idx}\u0000`;
    });
    const formatted = withTokens
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    return formatted.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => tokens[Number(idx)] || '');
  }

  /**
   * Strict DOM-tree HTML sanitizer for AI-generated Visual Pop-Up Cards (eliminates XSS!).
   */
  function sanitizeVisualHtml(rawHtml) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(rawHtml || ''), 'text/html');
    const BLOCKED_TAGS = new Set([
      'SCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'STYLE', 'LINK', 'META', 'BASE', 'FORM', 'INPUT', 'TEXTAREA',
    ]);
    const walk = (node) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          if (BLOCKED_TAGS.has(child.tagName)) {
            child.remove();
            continue;
          }
          for (const attr of Array.from(child.attributes)) {
            const name = attr.name.toLowerCase();
            const val = String(attr.value || '').trim();
            if (name.startsWith('on') || name === 'srcdoc') {
              child.removeAttribute(attr.name);
            } else if ((name === 'href' || name === 'src' || name === 'action') && !/^(https?:\/\/|mailto:|#|data:image\/(png|jpeg|jpg|webp|gif);base64,)/i.test(val)) {
              child.removeAttribute(attr.name);
            } else if (name === 'style' && /(expression|javascript:|url\s*\()/i.test(val)) {
              child.removeAttribute(attr.name);
            }
          }
          if (child.tagName === 'A') {
            child.setAttribute('rel', 'noopener noreferrer');
          }
          walk(child);
        }
      }
    };
    walk(doc.body);
    return doc.body.innerHTML;
  }

  /**
   * Lightweight, XSS-safe Markdown renderer for chat bubbles (headings, bold/italic, code + Copy button, lists, & tables)
   */
  function renderLightMarkdown(rawText) {
    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block (preserves literal <TAG> content inside code!)
      if (/^```/.test(line.trim())) {
        const codeLines = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) {
          codeLines.push(escapeHtml(lines[i]));
          i++;
        }
        i++; // skip closing ```
        out.push(
          `<div class="md-pre-wrap"><button type="button" class="code-copy-btn" title="Copy code">Copy</button><pre class="md-pre"><code>${codeLines.join('\n')}</code></pre></div>`
        );
        continue;
      }

      const cleanedLine = line.replace(/<\/?[A-Z][A-Z0-9_]{1,18}>/g, '').replace(/<ctrl\d+>/gi, '');

      // Markdown table (header row + separator row like | :--- | --- |)
      if (
        cleanedLine.includes('|') &&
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
        const headers = parseRow(cleanedLine);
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
      const hMatch = cleanedLine.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        const lvl = hMatch[1].length;
        out.push(`<div class="md-h md-h${lvl}">${formatInlineMarkdown(escapeHtml(hMatch[2]))}</div>`);
        i++;
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(cleanedLine)) {
        const items = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          const itemLine = lines[i].replace(/<\/?[A-Z][A-Z0-9_]{1,18}>/g, '').replace(/<ctrl\d+>/gi, '');
          items.push(`<li>${formatInlineMarkdown(escapeHtml(itemLine.replace(/^\s*[-*•]\s+/, '')))}</li>`);
          i++;
        }
        out.push(`<ul class="md-list">${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(cleanedLine)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const itemLine = lines[i].replace(/<\/?[A-Z][A-Z0-9_]{1,18}>/g, '').replace(/<ctrl\d+>/gi, '');
          items.push(`<li>${formatInlineMarkdown(escapeHtml(itemLine.replace(/^\s*\d+\.\s+/, '')))}</li>`);
          i++;
        }
        out.push(`<ol class="md-list">${items.join('')}</ol>`);
        continue;
      }

      // Empty line
      if (!cleanedLine.trim()) {
        out.push('<div class="md-gap"></div>');
        i++;
        continue;
      }

      out.push(`<p class="md-p">${formatInlineMarkdown(escapeHtml(cleanedLine))}</p>`);
      i++;
    }

    return out.join('');
  }

  let saveHistoryTimer = null;
  function scheduleSaveHistory() {
    if (saveHistoryTimer) clearTimeout(saveHistoryTimer);
    saveHistoryTimer = setTimeout(() => {
      saveHistoryTimer = null;
      void aura.saveHistory(persistedLog.slice(-80));
    }, 500);
  }

  // Delegated Copy button handler for chat bubbles & fenced code blocks
  chatFeed.addEventListener('click', async (e) => {
    const codeBtn = e.target.closest('.code-copy-btn');
    if (codeBtn) {
      const code = codeBtn.parentElement?.querySelector('pre code')?.textContent || '';
      if (await copyToClipboard(code)) {
        codeBtn.textContent = '✓';
        setTimeout(() => (codeBtn.textContent = 'Copy'), 1500);
      }
      return;
    }
    const msgBtn = e.target.closest('.msg-copy-btn');
    if (msgBtn) {
      const raw = msgBtn.dataset.copyText || msgBtn.closest('.msg')?.querySelector('.msg-body')?.innerText || '';
      if (await copyToClipboard(raw)) {
        msgBtn.textContent = '✓ Copied';
        setTimeout(() => (msgBtn.textContent = '📋 Copy'), 1500);
      }
    }
  });

  function appendChat(
    { role = 'assistant', text = '', source = '', imageDataUrl, links, visualPayload, memorySuggestionId },
    { skipPersist = false, targetContainer = null } = {}
  ) {
    const empty = chatFeed.querySelector('.empty-hint');
    if (empty) empty.remove();

    chatHistory.push({ role: role === 'user' ? 'user' : 'assistant', text });
    if (chatHistory.length > 160) chatHistory.shift();

    if (!skipPersist && settings.saveChatHistory) {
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
      if (persistedLog.length > 100) persistedLog.shift();
      scheduleSaveHistory();
    }

    const nearBottom =
      targetContainer !== null ||
      chatFeed.scrollHeight - chatFeed.scrollTop - chatFeed.clientHeight < 90;

    const el = document.createElement('div');
    el.className = `msg ${role}`;

    if (source || role === 'assistant') {
      const headRow = document.createElement('div');
      headRow.className = 'msg-head-row';
      const meta = document.createElement('div');
      meta.className = 'msg-meta';
      meta.textContent = source || (role === 'assistant' ? 'Mr. Handy' : '');
      headRow.appendChild(meta);
      if (role === 'assistant' && text) {
        const actWrap = document.createElement('div');
        actWrap.className = 'msg-actions-row';
        const speakBtn = document.createElement('button');
        speakBtn.type = 'button';
        speakBtn.className = 'msg-speak-btn';
        speakBtn.textContent = 'Speak';
        speakBtn.title = 'Read this reply aloud';
        speakBtn.addEventListener('click', () => {
          if (audio.isSpeakingOutput()) {
            stopSpeechNow();
          } else {
            orb.setState('speaking');
            setSpeakingButtons(true);
            speakOfflineWithUi(text, () => {
              orb.setState('idle');
              setSpeakingButtons(false);
            });
          }
        });
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'msg-copy-btn';
        copyBtn.textContent = 'Copy';
        copyBtn.title = 'Copy reply';
        copyBtn.dataset.copyText = text;
        actWrap.append(speakBtn, copyBtn);
        headRow.appendChild(actWrap);
      }
      el.appendChild(headRow);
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
          durationSec: 0,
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
        void refreshMemoryList(true);
      });

      const btnDismiss = document.createElement('button');
      btnDismiss.className = 'source-link';
      btnDismiss.textContent = '✕ Dismiss';
      btnDismiss.addEventListener('click', async () => {
        await aura.removeMemory(memorySuggestionId);
        memWrap.innerHTML = '<span style="font-size:11px;opacity:.7">Dismissed</span>';
        void refreshMemoryList(true);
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
          fromGallery: true,
        })
      );
      el.appendChild(img);
      addVisualToGallery({ kind: 'image', title: source || 'Visual', src: imageDataUrl, caption: text });
    }

    if (targetContainer) {
      targetContainer.appendChild(el);
    } else {
      chatFeed.appendChild(el);
      while (chatFeed.children.length > 150) {
        chatFeed.removeChild(chatFeed.firstChild);
      }
      if (nearBottom || role === 'user') {
        chatFeed.scrollTop = chatFeed.scrollHeight;
      }
    }
  }

  btnPanelClear.addEventListener('click', async () => {
    chatHistory.length = 0;
    persistedLog.length = 0;
    if (saveHistoryTimer) {
      clearTimeout(saveHistoryTimer);
      saveHistoryTimer = null;
    }
    await aura.clearHistory();
    chatFeed.innerHTML =
      '<div class="empty-hint" id="chat-empty-hint">Chat history cleared. Ready at your service!</div>';
    refreshModeBadges();
    showStatus('History cleared', 2200);
  });

  // Restore saved local history on boot in a single DocumentFragment reflow
  if (settings.saveChatHistory) {
    const saved = await aura.loadHistory();
    if (Array.isArray(saved) && saved.length) {
      const frag = document.createDocumentFragment();
      for (const item of saved) {
        persistedLog.push(item);
        appendChat(item, { skipPersist: true, targetContainer: frag });
      }
      chatFeed.appendChild(frag);
      chatFeed.scrollTop = chatFeed.scrollHeight;
    }
  }

  const visualGalleryKeys = new Set();
  function addVisualToGallery(item) {
    if (!item || item.fromGallery || (!item.src && !item.html)) return;
    const dedupKey = `${item.kind || ''}|${item.title || ''}|${String(item.src || item.html).slice(0, 120)}`;
    if (visualGalleryKeys.has(dedupKey)) return;
    visualGalleryKeys.add(dedupKey);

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
    tile.addEventListener('click', () =>
      showVisualPopCard({ ...item, durationSec: settings.mediaAutoCollapseSec, fromGallery: true })
    );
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
      wrap.innerHTML = sanitizeVisualHtml(payload.html);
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
    let lastShownSec = Math.ceil(mediaRemainingMs / 1000);
    updateMediaPinButton();

    mediaTimer = setInterval(() => {
      if (mediaPinned || mediaHovered) return;
      mediaRemainingMs -= 100;
      const pct = Math.max(0, (mediaRemainingMs / mediaTotalMs) * 100);
      mediaProgress.style.width = `${pct}%`;
      const curSec = Math.max(1, Math.ceil(mediaRemainingMs / 1000));
      if (curSec !== lastShownSec) {
        lastShownSec = curSec;
        updateMediaPinButton();
      }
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
      if (wakeSessionActive) scheduleWakeAutoSleep(9000);
      return;
    }

    audio.setOfflinePaused(true);
    orb.setState('thinking');
    showStatus('Transcribing locally…', 0);
    let hadError = false;

    try {
      const res = await aura.offlineTranscribePcm(base64Pcm16k);
      if (!res.ok) {
        hadError = true;
        showStatus(`STT error: ${res.error || 'unknown'}`, 4500);
        appendChat({ role: 'system', text: `Local STT error: ${res.error || 'unknown'}`, source: 'Speech Recognition' });
        orb.setState(offlineAutoActive ? 'listening' : 'offline');
        return;
      }
      if (!res.text) {
        showStatus('Didn’t catch words — try speaking closer to mic', 3500);
        orb.setState(offlineAutoActive ? 'listening' : 'offline');
        if (wakeSessionActive) scheduleWakeAutoSleep(9000);
        return;
      }
      const heardClean = res.text.trim();
      const heardSnippet = heardClean.length > 54 ? `…${heardClean.slice(-53)}` : heardClean;
      showStatus(`Heard: "${heardSnippet}"`, 2500);
      await handleUserPrompt(res.text, { forceLocal: settings.mode === 'offline-local' });
    } finally {
      audio.setOfflinePaused(false);
      if (!hadError && offlineAutoActive && settings.mode !== 'gemini-live') {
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
        if (continuousEye && !eyeTimer) {
          void aura.liveSendScreenFrame();
          eyeTimer = setInterval(() => {
            if (liveConnected && continuousEye) void aura.liveSendScreenFrame();
          }, 1500);
        }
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
    const needsReconnectForMode = Boolean(restoreMode && restoreMode !== settings.voiceInputMode);
    if (!audio.isSpeakingOutput() && orb.state !== 'speaking') {
      await disconnectAllVoice();
    } else if (needsReconnectForMode && liveConnected) {
      await aura.liveDisconnect();
      liveConnected = false;
      refreshModeBadges();
    } else {
      refreshModeBadges();
    }
    if (needsReconnectForMode) {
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
    clearWakeAutoSleep();
    liveConnected = false;
    autoMicActive = false;
    offlineAutoActive = false;
    wakeSessionActive = false;
    wakePriorVoiceMode = null;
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
    // Speculative UIA pre-scan the instant PTT starts so Step 0 has a warm UIA tree in RAM!
    if (typeof aura.prewarmUia === 'function') {
      void aura.prewarmUia().catch(() => {});
    }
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
      void ensureGeminiLiveConnected().then((ok) => {
        if (ok === true) return;
        pttDesired = false;
        pttRecording = false;
        audio.setPttGate(false);
        audio.setOfflineMode(settings.mode !== 'gemini-live');
        if (ok === 'failover') {
          orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
        }
        refreshModeBadges();
      });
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
        try {
          await audio.startMic();
        } catch (err) {
          showStatus(`Mic error: ${err?.message || err}`, 5000);
          return;
        }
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
      if (wakeSessionActive || offlineAutoActive) {
        return;
      }
      if (settings.voiceInputMode !== 'handsfree') {
        heldByMouse = true;
        void startPttHold();
      }
    });

    window.addEventListener('mouseup', () => {
      if (!heldByMouse) return;
      heldByMouse = false;
      if (settings.voiceInputMode !== 'handsfree') stopPttHold();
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
    if (wakeSessionActive) {
      void sleepWakeSession();
      return;
    }
    if (settings.voiceInputMode !== 'handsfree') void startPttHold();
    else void toggleAutoHandsFree();
  });

  aura.onPttUp(() => {
    if (recordingHotkey) return;
    if (settings.voiceInputMode !== 'handsfree') stopPttHold();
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
    clearWakeAutoSleep();
    wakeSessionActive = false;
    wakePriorVoiceMode = null;
    if (liveConnected) {
      await disconnectAllVoice();
    }
    pttDesired = false;
    pttRecording = false;
    settings = await aura.updateSettings({ voiceInputMode: next });

    const hk = formatHotkeyLabel(hotkeyInfo.shortcut || settings.pttHotkey);
    if (next === 'ptt') {
      offlineAutoActive = false;
      autoMicActive = false;
      audio.stopMic();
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
  async function handleUserPrompt(text, { forceLocal = false, includeScreen = false, fromTyped = false } = {}) {
    const clean = text.trim();
    if (!clean) return;
    const shouldSpeak = !fromTyped || settings.autoSpeakTypedReplies !== false;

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
      let liveStreamEl = null;
      let streamedAnySentence = false;
      const streamTtsQueue = [];
      let streamTtsBusy = false;
      let streamTtsAborted = false;
      const drainStreamTts = () => {
        if (streamTtsBusy || streamTtsAborted) return;
        const nextSentence = streamTtsQueue.shift();
        if (!nextSentence) {
          return;
        }
        streamTtsBusy = true;
        orb.setState('speaking');
        setSpeakingButtons(true);
        speakOfflineWithUi(nextSentence, () => {
          streamTtsBusy = false;
          if (streamTtsQueue.length > 0 && !streamTtsAborted) {
            drainStreamTts();
          } else if (!streamTtsAborted) {
            orb.setState(offlineAutoActive ? 'listening' : 'idle');
            if (!offlineAutoActive) {
              orbStatusPill.classList.add('hidden');
              syncOrbExtraHeight();
            }
          }
        });
      };
      const unsubStreamTts =
        shouldSpeak && typeof aura.onStreamTtsSentence === 'function'
          ? aura.onStreamTtsSentence((payload) => {
              const s = String(payload?.sentence || '').trim();
              if (!s || streamTtsAborted) return;
              streamedAnySentence = true;
              streamTtsQueue.push(s);
              drainStreamTts();
            })
          : () => {};
      const unsubStream = typeof aura.onStreamDelta === 'function'
        ? aura.onStreamDelta((ev) => {
            if (!ev || !ev.fullText) return;
            if (!liveStreamEl && chatFeed) {
              if (chatEmptyHint) chatEmptyHint.classList.add('hidden');
              liveStreamEl = document.createElement('div');
              liveStreamEl.className = 'chat-msg assistant streaming-live';
              liveStreamEl.innerHTML = `<div class="chat-meta">${escapeHtml(ev.source || 'Streaming…')}</div><div class="chat-body"></div>`;
              chatFeed.appendChild(liveStreamEl);
            }
            if (liveStreamEl) {
              const bodyEl = liveStreamEl.querySelector('.chat-body');
              if (bodyEl) bodyEl.textContent = ev.fullText;
              chatFeed.scrollTop = chatFeed.scrollHeight;
            }
          })
        : () => {};
      try {
        const res = await aura.askExternal({
          prompt: clean,
          includeScreen: includeScreen || continuousEye,
          history: chatHistory.slice(0, -1).slice(-8),
        });
        unsubStream();
        unsubStreamTts();
        if (liveStreamEl) {
          liveStreamEl.remove();
          liveStreamEl = null;
        }
        appendChat({
          role: 'assistant',
          text: res.text,
          source: res.source,
          imageDataUrl: res.imageDataUrl,
          links: res.links,
        });
        if (shouldSpeak && !streamedAnySentence) {
          orb.setState('speaking');
          setSpeakingButtons(true);
          showStatus(`Speaking (${res.source || 'External'})`, 0);
          await new Promise((resolve) => {
            speakOfflineWithUi(res.text, () => {
              orb.setState(offlineAutoActive ? 'listening' : 'idle');
              if (!offlineAutoActive) {
                orbStatusPill.classList.add('hidden');
                syncOrbExtraHeight();
              }
              resolve();
            });
          });
        } else if (!shouldSpeak) {
          orb.setState(offlineAutoActive ? 'listening' : 'idle');
          showStatus(`${res.source || 'External'} ✓`, 2500);
        }
        // Auto-sleep mic immediately after starting music so song lyrics never feed back into the mic!
        if (
          (wakeSessionActive || offlineAutoActive) &&
          (res.source === 'Instant Music ($0)' || /\b(started playing|auto-playing now)\b/i.test(res.text || ''))
        ) {
          await sleepWakeSession();
        }
      } catch (err) {
        streamTtsAborted = true;
        unsubStream();
        unsubStreamTts();
        if (liveStreamEl) {
          liveStreamEl.remove();
          liveStreamEl = null;
        }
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
      if (shouldSpeak) {
        orb.setState('speaking');
        setSpeakingButtons(true);
        showStatus('Speaking (Local Qwen4)', 0);
        await new Promise((resolve) => {
          speakOfflineWithUi(res.text, () => {
            orb.setState(offlineAutoActive ? 'listening' : 'offline');
            if (!offlineAutoActive) {
              orbStatusPill.classList.add('hidden');
              syncOrbExtraHeight();
            }
            resolve();
          });
        });
      } else {
        orb.setState(offlineAutoActive ? 'listening' : 'offline');
        showStatus('Local Qwen4 ✓', 2500);
      }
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

  function setPendingChatAttachment(att) {
    pendingChatAttachment = att || null;
    if (!chatAttachBar) return;
    if (pendingChatAttachment) {
      if (chatAttachName) chatAttachName.textContent = `📄 ${pendingChatAttachment.name}`;
      chatAttachBar.classList.remove('hidden');
      chatAttachBar.style.display = 'flex';
    } else {
      chatAttachBar.classList.add('hidden');
      chatAttachBar.style.display = 'none';
    }
  }

  btnAttachClear?.addEventListener('click', () => setPendingChatAttachment(null));

  btnChatAttach?.addEventListener('click', async () => {
    if (typeof aura.pickFileForChat !== 'function') return;
    const picked = await aura.pickFileForChat();
    if (picked && !picked.canceled && picked.filePath) {
      setPendingChatAttachment({ filePath: picked.filePath, name: picked.name || 'file' });
      chatInput?.focus();
    }
  });

  btnAttachSendPhone?.addEventListener('click', async () => {
    if (!pendingChatAttachment?.filePath || typeof aura.sendFileToPhone !== 'function') return;
    const att = pendingChatAttachment;
    const res = await aura.sendFileToPhone(att.filePath);
    if (res?.ok) {
      setPendingChatAttachment(null);
      appendChat({ role: 'system', text: `📱 Sent "${att.name}" to your paired Android phone!`, source: 'File Bridge' });
      showStatus(`Sent ${att.name} to phone ✓`, 4000);
    } else {
      showStatus(res?.error || 'Could not send file to phone', 4500);
    }
  });

  chatInput?.addEventListener('paste', async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const fileItem = items.find((it) => it.kind === 'file');
    if (!fileItem) return;
    const file = fileItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    const nativePath = (typeof aura.getPathForFile === 'function' ? aura.getPathForFile(file) : '') || file.path || '';
    if (nativePath) {
      setPendingChatAttachment({ filePath: nativePath, name: file.name || 'pasted-file' });
      showStatus(`Attached ${file.name || 'file'}`, 2500);
      return;
    }
    if (typeof aura.savePastedFile === 'function') {
      const reader = new FileReader();
      reader.onload = async () => {
        const b64 = String(reader.result || '').split(',')[1] || '';
        if (!b64) return;
        const ext = (file.type || 'image/png').split('/')[1] || 'png';
        const fname = file.name && file.name !== 'image.png' ? file.name : `screenshot-${Date.now()}.${ext}`;
        const saved = await aura.savePastedFile({ filename: fname, dataBase64: b64 });
        if (saved?.ok && saved.filePath) {
          setPendingChatAttachment({ filePath: saved.filePath, name: saved.name });
          showStatus(`Attached ${saved.name}`, 2500);
        }
      };
      reader.readAsDataURL(file);
    }
  });

  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = chatInput.value.trim();
    chatInput.value = '';
    if (pendingChatAttachment?.filePath) {
      const att = pendingChatAttachment;
      setPendingChatAttachment(null);
      if (/\b(send|push|transfer)\b.*\b(phone|android|mobile)\b/i.test(val)) {
        const res = await aura.sendFileToPhone(att.filePath);
        appendChat({
          role: 'system',
          text: res?.ok ? `📱 Sent "${att.name}" to your paired Android phone!` : (res?.error || 'Transfer failed'),
          source: 'File Bridge',
        });
        return;
      }
      orb.setState('thinking');
      showStatus(`Analyzing ${att.name}…`, 0);
      appendChat({ role: 'user', text: `📄 ${att.name}${val ? `\n${val}` : ''}`, source: 'Attached File' });
      try {
        const res = await aura.analyzeDroppedFile({ filePath: att.filePath, instruction: val });
        if (res?.ok) {
          appendChat({ role: 'assistant', text: res.text, source: res.source || 'File Analysis', imageDataUrl: res.imageDataUrl });
          showStatus(`Analyzed ${att.name} ✓`, 3500);
          if (settings.autoSpeakTypedReplies !== false) speakOfflineWithUi(res.text);
        } else {
          orb.setState('error');
          appendChat({ role: 'system', text: res?.error || 'Could not analyze file.', source: 'File Error' });
        }
      } catch (err) {
        unsubStream();
        if (liveStreamEl) {
          liveStreamEl.remove();
          liveStreamEl = null;
        }
        orb.setState('error');
        appendChat({ role: 'system', text: String(err?.message || err), source: 'File Error' });
      }
      return;
    }
    void handleUserPrompt(val, { fromTyped: true });
  });

  // Quick chips
  document.getElementById('chip-look').addEventListener('click', async () => {
    orb.setState('looking');
    try {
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
      orb.setState(settings.mode === 'offline-local' ? 'offline' : 'idle');
    } catch (err) {
      orb.setState('error');
      showStatus(`Screen capture failed: ${err?.message || err}`, 4500);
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
      syncOrbExtraHeight();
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
        btnSmarter.addEventListener('click', () => {
          if (typeof aura.recordRouterFeedback === 'function') {
            void aura.recordRouterFeedback(a.prompt || a.title || '', 'deep');
          }
          void aura.retryAgentSmarter(a.id);
        });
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
    try {
      const res = await aura.triggerAntigravity({ task, complexity: 'advanced' });
      appendChat({
        role: 'assistant',
        text: res.summary,
        source: res.tierUsed,
        imageDataUrl: res.lastScreenshotDataUrl,
      });
      orb.setState('idle');
      showStatus('Desktop action finished');
    } catch (err) {
      orb.setState('error');
      appendChat({ role: 'system', text: String(err?.message || err), source: 'PC Control Error' });
      showStatus('Desktop action failed', 4500);
    }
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
      selectWizardTab(btn.dataset.wtab);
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
    if (e.code === 'AltRight' && !e.ctrlKey && !e.shiftKey) return 'RightAlt';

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

  async function commitRecordedHotkey(acc) {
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
      : `Could not map ${formatHotkeyLabel(acc)} — try Ctrl+Space, Mouse4, RightAlt, Alt+A, or F8.`;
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
    hotkeyDisplay.textContent = 'Press key or Mouse4/5…';
    hotkeyFeedback.className = 'feedback-line';
    hotkeyFeedback.textContent = 'Press Ctrl+Space, RightAlt, F8–F24, CapsLock, or Mouse4/Mouse5 side buttons (Esc to cancel)';
  });

  window.addEventListener('keydown', async (e) => {
    if (!recordingHotkey) return;
    e.preventDefault();
    e.stopPropagation();
    const acc = keyEventToElectronAccelerator(e);
    if (!acc) return;
    await commitRecordedHotkey(acc);
  });

  window.addEventListener('mousedown', async (e) => {
    if (!recordingHotkey) return;
    if (e.button === 3 || e.button === 4) {
      e.preventDefault();
      e.stopPropagation();
      await commitRecordedHotkey(e.button === 3 ? 'Mouse4' : 'Mouse5');
    }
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
      if (lastScan.lmStudio.hasQwen4 && (!inputLmModel.value.trim() || inputLmModel.value.trim() === 'qwen/qwen4-35b-a3b')) {
        const qwenModel = lastScan.lmStudio.models.find((m) => /qwen[-_]?4/i.test(m));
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
    currentWizardTab = target;
    document.querySelectorAll('.wtab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.wtab === target);
    });
    document.querySelectorAll('.wtab-pane').forEach((p) => {
      p.classList.toggle('active', p.id === `wtab-${target}`);
    });
    if (target === 'logs') renderActivityLogs();
    if (target === 'voice') void refreshPiperStatus();
    if (target === 'connections') {
      void refreshMcpServersUi();
      void refreshAndroidStatus();
      void refreshCompanionStatus();
    }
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
    const copied = await copyToClipboard(text || '(No logs)');
    if (logsFeedbackEl) {
      logsFeedbackEl.className = copied ? 'feedback-line ok' : 'feedback-line err';
      logsFeedbackEl.textContent = copied
        ? `Copied ${cachedActivityLogs.length} log entries to clipboard!`
        : 'Clipboard copy failed.';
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
    const copied = await copyToClipboard(text || '(No errors or warnings recorded)');
    if (logsFeedbackEl) {
      logsFeedbackEl.className = copied ? 'feedback-line ok' : 'feedback-line err';
      logsFeedbackEl.textContent = copied
        ? `Copied ${errs.length} error/warning entries to clipboard!`
        : 'Clipboard copy failed.';
    }
  });

  if (typeof aura.onActivityLogEntry === 'function') {
    aura.onActivityLogEntry((entry) => {
      if (!entry) return;
      cachedActivityLogs.unshift(entry);
      if (cachedActivityLogs.length > 500) cachedActivityLogs.pop();
      updateLogsErrorBadge();
      if (currentView === 'wizard' && currentWizardTab === 'logs') renderActivityLogs();
    });
  }
  if (typeof aura.onActivityLogCleared === 'function') {
    aura.onActivityLogCleared(() => {
      cachedActivityLogs = [];
      updateLogsErrorBadge();
      if (currentView === 'wizard' && currentWizardTab === 'logs') renderActivityLogs();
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
  let cachedMemories = [];

  async function refreshMemoryList(forceFetch = true) {
    if (forceFetch || !cachedMemories.length) {
      const rawList = await aura.listMemories();
      cachedMemories = Array.isArray(rawList) ? rawList : [];
    }
    const allItems = cachedMemories;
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
    populateRoleModelDatalists(cachedExternalModels);
    return filtered.length;
  }

  const CURATED_ROLE_MODELS = {
    fast: [
      'openrouter/free',
      'google/gemini-3.5-flash-lite',
      'google/gemini-3.8-flash',
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'deepseek/deepseek-chat-v3-0324',
      'openrouter/auto',
    ],
    smart: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1',
      'openai/gpt-5',
      'google/gemini-2.5-pro',
      'deepseek/deepseek-r1',
      'openrouter/auto',
    ],
    desktop: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-5',
      'openai/gpt-4.1',
      'google/gemini-3.8-flash',
    ],
    vision: [
      'google/gemini-3.8-flash',
      'openai/gpt-4o-mini',
      'openai/gpt-4.1',
      'anthropic/claude-sonnet-4',
    ],
    search: [
      'perplexity/sonar',
      'perplexity/sonar-pro',
      'google/gemini-3.8-flash:online',
      'openai/gpt-4o-mini:online',
      'openrouter/auto',
    ],
    image: [
      'openai/gpt-image-1',
      'google/gemini-3.5-flash-image',
      'black-forest-labs/flux-1.1-pro',
      'dall-e-3',
    ],
  };

  function populateRoleModelDatalists(fetched = []) {
    const fill = (id, list) => {
      const dl = document.getElementById(id);
      if (!dl) return;
      dl.innerHTML = '';
      const seen = new Set();
      for (const item of list) {
        const val = typeof item === 'string' ? item : item?.id;
        if (!val || seen.has(val)) continue;
        seen.add(val);
        const opt = document.createElement('option');
        opt.value = val;
        if (typeof item === 'object' && item?.label) opt.label = item.label;
        dl.appendChild(opt);
      }
    };
    const arr = Array.isArray(fetched) ? fetched : [];
    fill('dl-ext-fast', [...CURATED_ROLE_MODELS.fast, ...arr.filter((m) => m.isFree || (m.promptPerM !== null && m.promptPerM <= 1)).slice(0, 40)]);
    fill('dl-ext-balanced', [...CURATED_ROLE_MODELS.smart.slice(0, 6), ...CURATED_ROLE_MODELS.fast.slice(0, 6), ...arr.slice(0, 50)]);
    fill('dl-ext-smart', [...CURATED_ROLE_MODELS.smart, ...arr.slice(0, 50)]);
    fill('dl-ext-desktop', [...CURATED_ROLE_MODELS.desktop, ...arr.filter((m) => m.supportsTools && m.supportsVision).slice(0, 35)]);
    fill('dl-ext-vision', [...CURATED_ROLE_MODELS.vision, ...arr.filter((m) => m.supportsVision).slice(0, 35)]);
    fill('dl-ext-search', [...CURATED_ROLE_MODELS.search, ...arr.filter((m) => /sonar|perplexity|search|online/i.test(m.id || '')).slice(0, 25)]);
    fill('dl-ext-image', [...CURATED_ROLE_MODELS.image, ...arr.filter((m) => /image|flux|dall-e|imagen|banana/i.test(m.id || '')).slice(0, 25)]);
  }
  populateRoleModelDatalists([]);

  [
    ['btn-set-ext-desktop', inputExtDesktopModel, 'Desktop / MCP'],
    ['btn-set-ext-vision', inputExtVisionModel, 'Vision'],
    ['btn-set-ext-search', inputExtSearchModel, 'Web Search'],
    ['btn-set-ext-image', inputExtImageModel, 'Image Gen'],
  ].forEach(([btnId, targetInput, label]) => {
    document.getElementById(btnId)?.addEventListener('click', () => {
      const val = selectExtFetchedModel?.value;
      if (!val || !targetInput) return;
      targetInput.value = val;
      if (extFetchFeedback) {
        extFetchFeedback.className = 'feedback-line ok';
        extFetchFeedback.textContent = `${label} model set to: ${val}`;
      }
    });
  });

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

  inputMemSearch?.addEventListener('input', () => void refreshMemoryList(false));
  selectMemFilter?.addEventListener('change', () => void refreshMemoryList(false));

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
    if (checkFocusSafe) checkFocusSafe.checked = settings.focusSafePopups !== false;
    if (checkUiaFirst) checkUiaFirst.checked = settings.preferUiaFirst !== false;
    if (checkLearnedSkills) checkLearnedSkills.checked = settings.learnedSkillsEnabled !== false;
    const cp = settings.commandPacks || {};
    if (packMediaAudio) packMediaAudio.checked = cp.mediaAudio !== false;
    if (packTimersAlarms) packTimersAlarms.checked = cp.timersAlarms !== false;
    if (packAppsWindows) packAppsWindows.checked = cp.appsWindows !== false;
    if (packFilesStorage) packFilesStorage.checked = cp.filesStorage !== false;
    if (packUiAutomation) packUiAutomation.checked = cp.uiAutomation !== false;
    if (packWebSearch) packWebSearch.checked = cp.webSearch !== false;
    if (packCompanionBridge) packCompanionBridge.checked = cp.companionBridge !== false;
    if (selectOfflineTtsEngine) selectOfflineTtsEngine.value = settings.offlineTtsEngine || 'auto';
    if (checkAutoSpeakTyped) checkAutoSpeakTyped.checked = settings.autoSpeakTypedReplies !== false;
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
    if (selectIntelligencePreset) selectIntelligencePreset.value = settings.intelligencePreset || 'auto';
    if (inputExtFastModel) inputExtFastModel.value = settings.externalFastModel || 'openrouter/free';
    if (inputExtBalancedModel) inputExtBalancedModel.value = settings.externalBalancedModel || '';
    inputExtModel.value = settings.externalModel || 'anthropic/claude-sonnet-4';
    if (inputExtDesktopModel) inputExtDesktopModel.value = settings.externalDesktopModel || '';
    if (inputExtVisionModel) inputExtVisionModel.value = settings.externalVisionModel || '';
    if (inputExtSearchModel) inputExtSearchModel.value = settings.externalSearchModel || '';
    if (inputExtImageModel) inputExtImageModel.value = settings.externalImageModel || '';
    if (checkExtAutoRoute) checkExtAutoRoute.checked = settings.externalAutoRoute !== false;
    void refreshLearnedSkillsList();
    inputExtKey.value = '';
    inputExtKey.placeholder = settings.hasExternalApiKey
      ? `Saved (${settings.externalApiKeyMasked}) — paste new key to replace`
      : 'Paste OpenRouter (sk-or-...) or OpenAI (sk-...) key';
    inputSaveDir.value = settings.imageSaveDir || '';
    selectDeepModel.value = settings.deepThinkerModel || 'gemini-4-carbon';
    selectDesktopModel.value = settings.desktopAgentModel || 'gemini-4-neon';
    selectImgTier.value = settings.preferHighPrecisionImage ? 'pro' : 'fast';
    inputLmUrl.value = settings.lmStudioBaseUrl;
    if (inputLmFastModel) inputLmFastModel.value = settings.lmStudioFastModel || '';
    inputLmModel.value = settings.lmStudioModel;
    selectAgApproval.value = settings.antigravityApproval;
    const selectAgEscalate = document.getElementById('select-ag-escalate');
    if (selectAgEscalate) selectAgEscalate.value = settings.autoEscalateAntigravity || 'ask';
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
    void refreshPiperStatus();
    void refreshMcpServersUi();
    void refreshAndroidStatus();
    void refreshCompanionStatus();
    await setView('wizard');
    void runSystemScan();
  }

  // ==================== OFFLINE PIPER BRITISH NEURAL VOICE UI ====================
  async function refreshPiperStatus() {
    if (!piperVoiceStatus || typeof aura.getPiperVoiceStatus !== 'function') return;
    try {
      const st = await aura.getPiperVoiceStatus();
      if (st?.installed) {
        piperVoiceStatus.className = 'badge ok';
        piperVoiceStatus.textContent = st.piperAvailable ? 'Ready Offline ✓' : 'Model Installed (pip install piper-tts)';
        if (piperVoiceDetail) {
          piperVoiceDetail.textContent = st.piperAvailable
            ? 'Offline British Neural voice (Alan en_GB) is installed and ready — 100% air-gapped, $0.'
            : 'Voice model downloaded! Install Python package "piper-tts" (pip install piper-tts) to synthesize offline.';
        }
        if (btnDownloadPiper) {
          btnDownloadPiper.textContent = 'Re-verify / Re-download Voice';
          btnDownloadPiper.className = 'btn-ghost tiny';
        }
      } else {
        piperVoiceStatus.className = 'badge warn';
        piperVoiceStatus.textContent = 'Not Downloaded';
        if (btnDownloadPiper) {
          btnDownloadPiper.textContent = 'Download Offline British Voice (~63 MB)';
          btnDownloadPiper.className = 'btn-accent tiny';
        }
      }
    } catch {
      // ignore
    }
  }

  btnDownloadPiper?.addEventListener('click', async () => {
    if (typeof aura.downloadPiperVoice !== 'function') return;
    btnDownloadPiper.disabled = true;
    btnDownloadPiper.textContent = 'Downloading…';
    piperProgressWrap?.classList.remove('hidden');
    if (piperProgressFill) piperProgressFill.style.width = '5%';
    try {
      const res = await aura.downloadPiperVoice();
      if (res?.ok) {
        showStatus('Offline British Neural Voice ready ✓', 4500);
      } else {
        showStatus(`Piper download failed: ${res?.error || 'network error'}`, 5000);
      }
    } finally {
      btnDownloadPiper.disabled = false;
      piperProgressWrap?.classList.add('hidden');
      await refreshPiperStatus();
    }
  });

  if (typeof aura.onPiperDownloadProgress === 'function') {
    aura.onPiperDownloadProgress((p) => {
      if (!p) return;
      const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
      if (piperProgressFill) piperProgressFill.style.width = `${pct}%`;
      if (piperVoiceDetail && p.file) {
        piperVoiceDetail.textContent = `Downloading ${p.file}… ${pct}%`;
      }
    });
  }

  // ==================== DUAL LOCAL LM STUDIO PRESET CHIPS ====================
  document.querySelectorAll('[data-lm-fast-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (inputLmFastModel) inputLmFastModel.value = btn.getAttribute('data-lm-fast-preset') || '';
    });
  });
  document.querySelectorAll('[data-lm-heavy-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (inputLmModel) inputLmModel.value = btn.getAttribute('data-lm-heavy-preset') || 'qwen/qwen4-35b-a3b';
    });
  });

  // ==================== EXTERNAL MCP SERVER HUB UI ====================
  let cachedMcpStatuses = [];
  let cachedMcpPresets = [];
  let activeMcpCat = 'all';
  let selectedMcpPreset = null;

  function syncMcpTransportVisibility() {
    const isHttp = (selectMcpTransport?.value || 'stdio') === 'http';
    mcpStdioCmdWrap?.classList.toggle('hidden', isHttp);
    mcpStdioArgsWrap?.classList.toggle('hidden', isHttp);
    mcpHttpUrlWrap?.classList.toggle('hidden', !isHttp);
    mcpHttpTokenWrap?.classList.toggle('hidden', !isHttp);
  }
  selectMcpTransport?.addEventListener('change', syncMcpTransportVisibility);

  function showMcpSetupGuide(title, text) {
    if (!mcpSetupGuideBox) return;
    if (!text) {
      mcpSetupGuideBox.classList.add('hidden');
      mcpSetupGuideBox.innerHTML = '';
      return;
    }
    mcpSetupGuideBox.classList.remove('hidden');
    mcpSetupGuideBox.textContent = '';
    const strong = document.createElement('strong');
    strong.textContent = `How to enable MCP in ${title}: `;
    const span = document.createElement('span');
    span.textContent = text;
    mcpSetupGuideBox.append(strong, span);
  }

  function applyMcpPresetToForm(preset) {
    selectedMcpPreset = preset;
    if (inputMcpName) inputMcpName.value = preset.name || '';
    if (selectMcpTransport) selectMcpTransport.value = preset.transport || 'stdio';
    syncMcpTransportVisibility();
    if (inputMcpCmd) inputMcpCmd.value = preset.command || '';
    if (inputMcpArgs) {
      inputMcpArgs.value = (preset.args || [])
        .map((a) => (/\s/.test(a) ? `"${a}"` : a))
        .join(' ');
    }
    if (inputMcpUrl) inputMcpUrl.value = preset.url || '';
    if (inputMcpBearer) {
      inputMcpBearer.value = '';
      inputMcpBearer.placeholder = preset.bearerPlaceholder || 'Bearer / Access Token';
    }
    if (mcpEnvFieldsWrap) {
      mcpEnvFieldsWrap.innerHTML = '';
      for (const f of preset.envFields || []) {
        const lbl = document.createElement('label');
        const sp = document.createElement('span');
        sp.textContent = `${f.label} (${f.key})`;
        const inp = document.createElement('input');
        inp.type = f.secret ? 'password' : 'text';
        inp.dataset.mcpEnvKey = f.key;
        inp.placeholder = f.placeholder || '';
        inp.value = f.defaultValue || '';
        lbl.append(sp, inp);
        mcpEnvFieldsWrap.appendChild(lbl);
      }
    }
    showMcpSetupGuide(preset.name, preset.setupSteps || '');
    if (mcpManualAccordion) mcpManualAccordion.open = true;
    renderMcpPresetGallery();
    inputMcpName?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function runGuidedMcpSetup(presetId) {
    if (typeof aura.setupMcpGuided !== 'function') return;
    if (mcpFeedback) {
      mcpFeedback.className = 'feedback-line';
      mcpFeedback.textContent = 'Setting up MCP connection…';
    }
    try {
      const res = await aura.setupMcpGuided(presetId);
      if (!res?.ok) {
        if (mcpFeedback) {
          mcpFeedback.className = 'feedback-line err';
          mcpFeedback.textContent = res?.error || 'Could not set up MCP preset.';
        }
        return;
      }
      if (res.preset && res.needsSecret) {
        applyMcpPresetToForm(res.preset);
      } else {
        await refreshMcpServersUi(true);
      }
      if (res.agentStarted) {
        // Collapse straight to the compact floating orb so Mr. Handy's expanded window never blocks the target app!
        await setView('orb');
        showStatus(`Guided setup running for ${res.preset?.name || 'MCP'}…`, 5000);
      }
      if (mcpFeedback) {
        mcpFeedback.className = 'feedback-line ok';
        mcpFeedback.textContent = res.message || 'MCP setup updated!';
      }
    } catch (err) {
      if (mcpFeedback) {
        mcpFeedback.className = 'feedback-line err';
        mcpFeedback.textContent = String(err?.message || err);
      }
    }
  }

  function renderMcpPresetGallery() {
    if (!mcpPresetGallery) return;
    const configured = Array.isArray(settings.mcpServers) ? settings.mcpServers : [];
    const addedPresetIds = new Set(configured.map((s) => s.presetId).filter(Boolean));
    const filtered = (cachedMcpPresets || []).filter(
      (p) => activeMcpCat === 'all' || p.category === activeMcpCat
    );
    mcpPresetGallery.innerHTML = '';
    for (const preset of filtered) {
      const card = document.createElement('div');
      card.className = 'mcp-preset-card' + (selectedMcpPreset?.id === preset.id ? ' selected' : '');
      card.setAttribute('role', 'button');
      card.tabIndex = 0;

      const head = document.createElement('div');
      head.className = 'mcp-preset-head';
      const nameEl = document.createElement('span');
      nameEl.className = 'mcp-preset-name';
      nameEl.textContent = preset.name;
      const tag = document.createElement('span');
      if (addedPresetIds.has(preset.id)) {
        tag.className = 'mcp-preset-tag added';
        tag.textContent = 'Added ✓';
      } else if (preset.detectedInstalled) {
        tag.className = 'mcp-preset-tag detected';
        tag.textContent = 'Detected ✓';
      } else {
        tag.className = 'mcp-preset-tag';
        tag.textContent = preset.transport === 'http' ? 'HTTP' : 'Stdio';
      }
      head.append(nameEl, tag);

      const desc = document.createElement('div');
      desc.className = 'mcp-preset-desc';
      desc.textContent = preset.tagline;

      const foot = document.createElement('div');
      foot.style.cssText = 'display:flex;gap:5px;margin-top:4px;';
      const btnGuided = document.createElement('button');
      btnGuided.type = 'button';
      btnGuided.className = 'btn-accent tiny';
      btnGuided.style.fontSize = '10px';
      btnGuided.textContent = addedPresetIds.has(preset.id) ? 'Reconnect' : '✨ Set Up For Me';
      btnGuided.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void runGuidedMcpSetup(preset.id);
      });
      foot.appendChild(btnGuided);

      card.append(head, desc, foot);
      card.addEventListener('click', () => applyMcpPresetToForm(preset));
      mcpPresetGallery.appendChild(card);
    }

    if (mcpDetectedSummary) {
      const detected = (cachedMcpPresets || []).filter((p) => p.detectedInstalled);
      if (detected.length) {
        mcpDetectedSummary.textContent = `Detected on this PC: ${detected.map((p) => p.name).join(', ')} — click any card below to enable swift MCP control!`;
      } else {
        mcpDetectedSummary.textContent = 'Click any app preset below for 1-click setup + exact in-app MCP toggle instructions.';
      }
    }
  }

  mcpGalleryCats?.querySelectorAll('[data-mcp-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeMcpCat = btn.getAttribute('data-mcp-cat') || 'all';
      mcpGalleryCats.querySelectorAll('[data-mcp-cat]').forEach((b) => b.classList.toggle('active', b === btn));
      renderMcpPresetGallery();
    });
  });

  btnGuideOpenMcp?.addEventListener('click', () => {
    setWizardTab('connections');
    mcpPresetGallery?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  function renderMcpServersList() {
    if (!mcpServersList) return;
    const configured = Array.isArray(settings.mcpServers) ? settings.mcpServers : [];
    const statusMap = new Map((cachedMcpStatuses || []).map((s) => [s.id, s]));
    mcpServersList.innerHTML = '';

    if (!configured.length) {
      mcpServersList.innerHTML =
        '<div class="helper-text">No MCP app servers attached yet — pick a preset above (Spotify, PhotoCraft, VectorCraft, Blender, Figma, etc.) or enter a custom Stdio/HTTP server below.</div>';
      return;
    }

    for (const srv of configured) {
      const st = statusMap.get(srv.id);
      const row = document.createElement('div');
      row.className = 'routine-row';

      const meta = document.createElement('div');
      meta.className = 'routine-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'routine-name';
      const modeTag = srv.transport === 'http' ? 'HTTP' : srv.command || 'Stdio';
      nameEl.textContent = `${srv.name} (${modeTag})${srv.readOnly ? ' • Read-Only' : ''}`;
      const detailEl = document.createElement('div');
      detailEl.className = 'routine-steps';
      if (st?.connected) {
        detailEl.textContent = `✓ Connected • ${st.toolCount || 0} tools ready`;
      } else if (st?.lastError || st?.error) {
        detailEl.textContent = `⚠ ${st.lastError || st.error}`;
      } else if (srv.transport === 'http') {
        detailEl.textContent = srv.url || 'Remote HTTP MCP';
      } else {
        detailEl.textContent = `${srv.command} ${(srv.args || []).join(' ')}`.trim();
      }
      meta.append(nameEl, detailEl);

      const actions = document.createElement('div');
      actions.className = 'routine-actions';
      const badge = document.createElement('span');
      badge.className = st?.connected ? 'badge ok' : srv.enabled === false ? 'badge pending' : 'badge warn';
      badge.textContent = st?.connected ? `${st.toolCount || 0} tools` : srv.enabled === false ? 'Paused' : 'Offline';

      const presetMatch = (cachedMcpPresets || []).find((p) => p.id === srv.presetId);
      const hintText = srv.setupHint || presetMatch?.setupSteps;
      if (hintText) {
        const btnHint = document.createElement('button');
        btnHint.type = 'button';
        btnHint.className = 'btn-ghost tiny';
        btnHint.textContent = '?';
        btnHint.title = 'How to enable MCP inside this app';
        btnHint.addEventListener('click', () => showMcpSetupGuide(srv.name, hintText));
        actions.appendChild(btnHint);
      }

      const btnToggle = document.createElement('button');
      btnToggle.type = 'button';
      btnToggle.className = 'btn-ghost tiny';
      btnToggle.textContent = srv.enabled === false ? 'Resume' : 'Pause';
      btnToggle.addEventListener('click', async () => {
        const next = (settings.mcpServers || []).map((x) =>
          x.id === srv.id ? { ...x, enabled: x.enabled === false } : x
        );
        settings = await aura.updateSettings({ mcpServers: next });
        await refreshMcpServersUi();
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-ghost tiny';
      btnDel.textContent = '✕';
      btnDel.title = 'Remove MCP server';
      btnDel.addEventListener('click', async () => {
        const next = (settings.mcpServers || []).filter((x) => x.id !== srv.id);
        settings = await aura.updateSettings({ mcpServers: next });
        await refreshMcpServersUi();
      });

      actions.append(badge, btnToggle, btnDel);
      row.append(meta, actions);
      mcpServersList.appendChild(row);
    }
  }

  async function refreshMcpServersUi(rescanPresets = false) {
    if (typeof aura.listMcpServers === 'function') {
      try {
        cachedMcpStatuses = (await aura.listMcpServers()) || [];
      } catch {
        cachedMcpStatuses = [];
      }
    }
    if ((rescanPresets || !cachedMcpPresets.length) && typeof aura.listMcpPresets === 'function') {
      try {
        cachedMcpPresets = (await aura.listMcpPresets()) || [];
      } catch {
        cachedMcpPresets = [];
      }
    }
    renderMcpPresetGallery();
    renderMcpServersList();
  }

  btnMcpScan?.addEventListener('click', async () => {
    if (btnMcpScan) btnMcpScan.textContent = 'Scanning…';
    try {
      await refreshMcpServersUi(true);
    } finally {
      if (btnMcpScan) btnMcpScan.textContent = 'Detect Installed Apps';
    }
  });

  btnAddMcp?.addEventListener('click', async () => {
    const name = (inputMcpName?.value || '').trim();
    const transport = selectMcpTransport?.value === 'http' ? 'http' : 'stdio';
    const command = (inputMcpCmd?.value || '').trim();
    const rawArgs = (inputMcpArgs?.value || '').trim();
    const url = (inputMcpUrl?.value || '').trim();
    const bearerToken = (inputMcpBearer?.value || '').trim();
    const readOnly = Boolean(checkMcpReadOnly?.checked);

    if (!name || (transport === 'stdio' && !command) || (transport === 'http' && !/^https?:\/\//i.test(url))) {
      if (mcpFeedback) {
        mcpFeedback.className = 'feedback-line err';
        mcpFeedback.textContent =
          transport === 'http'
            ? 'Enter a Server Name and a valid http(s):// MCP Endpoint URL.'
            : 'Enter both a Server Name and Command (e.g. npx, uvx, or photocraft-cli).';
      }
      return;
    }

    const args = [];
    const re = /"([^"]+)"|'([^']+)'|(\S+)/g;
    let m;
    while ((m = re.exec(rawArgs)) !== null) {
      args.push(m[1] || m[2] || m[3]);
    }

    // Collect dynamic preset env fields + manual KEY=value textarea (encrypted by settingsStore)
    const env = {};
    mcpEnvFieldsWrap?.querySelectorAll('input[data-mcp-env-key]').forEach((inp) => {
      const k = inp.getAttribute('data-mcp-env-key');
      const v = (inp.value || '').trim();
      if (k && v) env[k] = v;
    });
    for (const line of String(inputMcpEnv?.value || '').split(/\r?\n/)) {
      const eq = line.indexOf('=');
      if (eq > 0) {
        const k = line.slice(0, eq).trim();
        const v = line.slice(eq + 1).trim();
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && v) env[k] = v;
      }
    }

    const newEntry = {
      id: selectedMcpPreset?.id ? `mcp-${selectedMcpPreset.id}-${Date.now().toString(36).slice(-4)}` : `mcp-${Date.now()}`,
      name,
      transport,
      command: transport === 'stdio' ? command : '',
      args: transport === 'stdio' ? args : [],
      url: transport === 'http' ? url : undefined,
      bearerToken: transport === 'http' && bearerToken ? bearerToken : undefined,
      env: Object.keys(env).length ? env : undefined,
      readOnly,
      presetId: selectedMcpPreset?.id,
      setupHint: selectedMcpPreset?.setupSteps,
      enabled: true,
    };

    const next = [...(Array.isArray(settings.mcpServers) ? settings.mcpServers : []), newEntry];
    settings = await aura.updateSettings({ mcpServers: next });
    if (inputMcpName) inputMcpName.value = '';
    if (inputMcpCmd) inputMcpCmd.value = '';
    if (inputMcpArgs) inputMcpArgs.value = '';
    if (inputMcpUrl) inputMcpUrl.value = '';
    if (inputMcpBearer) inputMcpBearer.value = '';
    if (inputMcpEnv) inputMcpEnv.value = '';
    if (mcpEnvFieldsWrap) mcpEnvFieldsWrap.innerHTML = '';
    if (checkMcpReadOnly) checkMcpReadOnly.checked = false;
    selectedMcpPreset = null;
    if (mcpFeedback) {
      mcpFeedback.className = 'feedback-line ok';
      mcpFeedback.textContent = `Saved "${name}" (secrets encrypted) — connecting…`;
    }
    if (typeof aura.reconnectMcpServers === 'function') {
      cachedMcpStatuses = (await aura.reconnectMcpServers()) || [];
    }
    renderMcpPresetGallery();
    renderMcpServersList();
  });

  btnMcpReconnect?.addEventListener('click', async () => {
    if (typeof aura.reconnectMcpServers !== 'function') return;
    btnMcpReconnect.textContent = 'Connecting…';
    try {
      cachedMcpStatuses = (await aura.reconnectMcpServers()) || [];
      renderMcpServersList();
      if (mcpFeedback) {
        const up = cachedMcpStatuses.filter((s) => s.connected).length;
        mcpFeedback.className = 'feedback-line ok';
        mcpFeedback.textContent = `Reconnected: ${up}/${cachedMcpStatuses.length} MCP servers active.`;
      }
    } finally {
      btnMcpReconnect.textContent = '↻ Reconnect Servers';
    }
  });

  if (typeof aura.onMcpUpdated === 'function') {
    aura.onMcpUpdated((list) => {
      cachedMcpStatuses = Array.isArray(list) ? list : [];
      if (currentView === 'wizard' && currentWizardTab === 'connections') {
        renderMcpServersList();
        void refreshAndroidStatus();
      }
    });
  }

  // ==================== ANDROID DEVICE BRIDGE (USB / WIRELESS ADB MCP) ====================
  let androidMcpAttached = false;

  async function refreshAndroidStatus() {
    if (!statusAndroid || typeof aura.getAndroidStatus !== 'function') return;
    try {
      const st = await aura.getAndroidStatus();
      androidMcpAttached = Boolean(st?.mcpAttached);
      const readyDevices = (st?.devices || []).filter((d) => d.state === 'device');
      const unauthDevices = (st?.devices || []).filter((d) => d.state === 'unauthorized');

      if (!st?.adbInstalled) {
        statusAndroid.className = 'badge warn';
        statusAndroid.textContent = 'ADB Not Found';
        if (detailAndroid) {
          detailAndroid.textContent = 'Install Android Platform-Tools (adb.exe) into %LOCALAPPDATA%\\Android\\Sdk\\platform-tools to enable phone control.';
        }
      } else if (readyDevices.length) {
        statusAndroid.className = 'badge ok';
        const first = readyDevices[0];
        statusAndroid.textContent = st.mcpConnected
          ? `${first.model || first.serial} • ${st.mcpToolCount} Tools ✓`
          : `${first.model || first.serial} Connected ✓`;
        if (detailAndroid) {
          const listStr = readyDevices.map((d) => `${d.model || d.serial} (${d.transport})`).join(', ');
          detailAndroid.textContent = st.mcpConnected
            ? `Active: ${listStr} • ${st.mcpToolCount} Android tools live in Gemini & External modes.`
            : `Detected: ${listStr} • Click "Enable Android MCP Bridge" to let Mr. Handy control your phone by voice.`;
        }
      } else if (unauthDevices.length) {
        statusAndroid.className = 'badge warn';
        statusAndroid.textContent = 'Unlock & Allow USB Debugging';
        if (detailAndroid) {
          detailAndroid.textContent = `Phone detected (${unauthDevices[0].serial}) — unlock your phone and tap "Allow USB debugging".`;
        }
      } else {
        statusAndroid.className = st.mcpConnected ? 'badge ok' : 'badge pending';
        statusAndroid.textContent = st.mcpConnected ? `Bridge Ready (${st.mcpToolCount} tools) • No Phone` : 'ADB Ready • Plug in Phone';
        if (detailAndroid) {
          detailAndroid.textContent = `ADB detected (${st.adbPath}). Plug in via USB (USB Debugging ON) or connect over Wi-Fi below.`;
        }
      }

      if (btnAndroidToggle) {
        btnAndroidToggle.textContent = androidMcpAttached ? 'Disable Android Bridge' : 'Enable Android MCP Bridge';
        btnAndroidToggle.className = androidMcpAttached ? 'btn-ghost tiny' : 'btn-accent tiny';
      }
    } catch {
      // ignore
    }
  }

  btnAndroidRefresh?.addEventListener('click', () => void refreshAndroidStatus());

  btnAndroidToggle?.addEventListener('click', async () => {
    if (typeof aura.toggleAndroidMcp !== 'function') return;
    btnAndroidToggle.disabled = true;
    const targetEnable = !androidMcpAttached;
    if (androidFeedback) {
      androidFeedback.className = 'feedback-line';
      androidFeedback.textContent = targetEnable ? 'Connecting built-in Android MCP server…' : 'Disconnecting Android MCP server…';
    }
    try {
      const res = await aura.toggleAndroidMcp(targetEnable);
      if (androidFeedback) {
        androidFeedback.className = res?.ok ? 'feedback-line ok' : 'feedback-line err';
        androidFeedback.textContent = targetEnable
          ? res?.connected
            ? `Android MCP Bridge active (${res.toolCount} tools exposed to Mr. Handy)!`
            : 'Android Bridge saved — reconnect once ADB is available.'
          : 'Android MCP Bridge disabled.';
      }
      await refreshMcpServersUi();
      await refreshAndroidStatus();
    } finally {
      btnAndroidToggle.disabled = false;
    }
  });

  btnAndroidConnect?.addEventListener('click', async () => {
    if (typeof aura.connectAndroidWireless !== 'function') return;
    const address = (inputAndroidAddr?.value || '').trim();
    const pairingCode = (inputAndroidCode?.value || '').trim();
    if (!address) {
      if (androidFeedback) {
        androidFeedback.className = 'feedback-line err';
        androidFeedback.textContent = 'Enter your phone’s Wireless Debugging IP:port first.';
      }
      return;
    }
    btnAndroidConnect.disabled = true;
    if (androidFeedback) {
      androidFeedback.className = 'feedback-line';
      androidFeedback.textContent = pairingCode ? `Pairing & connecting ${address}…` : `Connecting to ${address}…`;
    }
    try {
      const res = await aura.connectAndroidWireless({ address, pairingCode: pairingCode || undefined });
      if (androidFeedback) {
        androidFeedback.className = res?.ok ? 'feedback-line ok' : 'feedback-line err';
        androidFeedback.textContent = res?.message || (res?.ok ? 'Connected!' : 'Connection failed.');
      }
      if (res?.ok && inputAndroidCode) inputAndroidCode.value = '';
      await refreshAndroidStatus();
    } finally {
      btnAndroidConnect.disabled = false;
    }
  });

  // ==================== COMPANION BRIDGE & REMOTE SYNC UI ====================
  let companionState = null;

  function renderCompanionStatus(st) {
    if (!st || !statusCompanion) return;
    companionState = st;

    if (st.running) {
      statusCompanion.className = 'badge ok';
      const onlineCnt = (st.devices || []).filter((d) => d.online).length;
      statusCompanion.textContent = st.tunnelUrl
        ? `Online + Remote Tunnel ✓`
        : onlineCnt
          ? `Listening :${st.port} (${onlineCnt} online) ✓`
          : `Listening :${st.port} ✓`;
      if (detailCompanion) {
        const urls = [st.tunnelUrl, ...(st.tailscaleUrls || []), ...(st.lanUrls || [])].filter(Boolean);
        detailCompanion.textContent = urls.length
          ? `Bridge URLs: ${urls.join(' • ')}`
          : `Listening on ${st.localUrl}`;
      }
    } else {
      statusCompanion.className = 'badge pending';
      statusCompanion.textContent = 'Off';
      if (detailCompanion) {
        detailCompanion.textContent =
          'Start the Companion Bridge to pair your Android phone over Wi-Fi or a zero-UAC Remote HTTPS Tunnel (Memory sync + Local Qwen4 + Voice Bridge).';
      }
    }

    if (btnCompanionToggle) {
      btnCompanionToggle.textContent = st.running ? 'Stop Bridge' : 'Start Companion Bridge';
      btnCompanionToggle.className = st.running ? 'btn-ghost tiny' : 'btn-accent tiny';
    }
    if (btnCompanionTunnel) {
      btnCompanionTunnel.textContent = st.tunnelRunning ? '■ Stop Remote Tunnel' : '🌐 Remote HTTPS Tunnel (No UAC)';
      btnCompanionTunnel.className = st.tunnelRunning ? 'btn-warn tiny' : 'btn-ghost tiny';
    }

    if (checkCompanionShareKeys) {
      checkCompanionShareKeys.checked = st.shareApiKeysWithPaired !== false;
    }
    if (inputCfHostname && !inputCfHostname.matches(':focus') && st.cloudflareTunnelHostname) {
      inputCfHostname.value = st.cloudflareTunnelHostname;
    }
    if (inputCfToken && !inputCfToken.matches(':focus')) {
      inputCfToken.placeholder = st.hasCloudflareToken
        ? 'Permanent token saved ✓ (paste to replace, or save blank to clear)'
        : 'Paste token (leave blank for Quick Tunnel)';
    }

    if (companionPairBox && companionPairText) {
      if (st.activePairingCode && st.pairingExpiresAt > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((st.pairingExpiresAt - Date.now()) / 60000));
        const primaryUrl = st.tunnelUrl || (st.lanUrls && st.lanUrls[0]) || st.localUrl;
        companionPairText.textContent = `Pairing Code: ${st.activePairingCode} (expires in ~${minsLeft}m) • URL: ${primaryUrl}`;
        if (companionPairQr) {
          if (st.qrDataUrl) {
            companionPairQr.src = st.qrDataUrl;
            companionPairQr.style.display = 'block';
          } else {
            companionPairQr.style.display = 'none';
          }
        }
        companionPairBox.classList.remove('hidden');
      } else {
        companionPairBox.classList.add('hidden');
        if (companionPairQr) companionPairQr.style.display = 'none';
      }
    }

    if (companionDevicesList) {
      const devs = Array.isArray(st.devices) ? st.devices : [];
      companionDevicesList.innerHTML = '';
      for (const d of devs) {
        const row = document.createElement('div');
        row.className = 'routine-row';
        const meta = document.createElement('div');
        meta.className = 'routine-meta';
        const nm = document.createElement('div');
        nm.className = 'routine-name';
        nm.textContent = `${d.online ? '🟢' : '⚪'} ${d.name} (${d.platform})`;
        const sub = document.createElement('div');
        sub.className = 'routine-steps';
        sub.textContent = `ID: ${d.id} • Last seen: ${new Date(d.lastSeenAt).toLocaleTimeString()}`;
        meta.append(nm, sub);

        const acts = document.createElement('div');
        acts.className = 'routine-actions';
        const btnRevoke = document.createElement('button');
        btnRevoke.type = 'button';
        btnRevoke.className = 'btn-ghost tiny';
        btnRevoke.textContent = 'Revoke';
        btnRevoke.addEventListener('click', async () => {
          const r = await aura.revokeCompanionDevice(d.id);
          if (r?.status) renderCompanionStatus(r.status);
        });
        acts.appendChild(btnRevoke);
        row.append(meta, acts);
        companionDevicesList.appendChild(row);
      }
    }
  }

  async function refreshCompanionStatus() {
    if (typeof aura.getCompanionStatus !== 'function') return;
    try {
      renderCompanionStatus(await aura.getCompanionStatus());
    } catch {
      // ignore
    }
  }

  btnCompanionToggle?.addEventListener('click', async () => {
    if (typeof aura.setCompanionEnabled !== 'function') return;
    btnCompanionToggle.disabled = true;
    try {
      const next = !(companionState && companionState.running);
      const st = await aura.setCompanionEnabled(next);
      renderCompanionStatus(st);
      if (companionFeedback) {
        companionFeedback.className = 'feedback-line ok';
        companionFeedback.textContent = next ? `Companion Bridge listening on port ${st.port}!` : 'Companion Bridge stopped.';
      }
    } finally {
      btnCompanionToggle.disabled = false;
    }
  });

  checkCompanionShareKeys?.addEventListener('change', async () => {
    if (typeof aura.setCompanionShareKeys !== 'function') return;
    const st = await aura.setCompanionShareKeys(Boolean(checkCompanionShareKeys.checked));
    renderCompanionStatus(st);
    if (companionFeedback) {
      companionFeedback.className = 'feedback-line ok';
      companionFeedback.textContent = checkCompanionShareKeys.checked
        ? 'Paired Android devices can securely pull your Gemini/OpenRouter keys into Android Keystore.'
        : 'API key sharing disabled for companion devices.';
    }
  });

  btnSaveCfTunnel?.addEventListener('click', async () => {
    if (typeof aura.setCompanionNamedTunnel !== 'function') return;
    const st = await aura.setCompanionNamedTunnel({
      token: inputCfToken?.value || '',
      hostname: inputCfHostname?.value || '',
    });
    if (inputCfToken) inputCfToken.value = '';
    renderCompanionStatus(st);
    if (companionFeedback) {
      companionFeedback.className = 'feedback-line ok';
      companionFeedback.textContent = st?.hasCloudflareToken
        ? `Saved permanent Cloudflare tunnel (${st.cloudflareTunnelHostname}). Click Remote HTTPS Tunnel to connect!`
        : 'Cleared permanent Cloudflare tunnel config (will use Quick Tunnel).';
    }
  });

  btnCompanionPair?.addEventListener('click', async () => {
    if (typeof aura.generateCompanionPairCode !== 'function') return;
    if (!companionState?.running) {
      await aura.setCompanionEnabled(true);
    }
    const res = await aura.generateCompanionPairCode();
    await refreshCompanionStatus();
    if (res?.code) {
      const bundle = res.qrPayload || `${(res.urls && res.urls[0]) || 'http://127.0.0.1:17892'} | code=${res.code}`;
      await copyToClipboard(bundle);
      if (companionFeedback) {
        companionFeedback.className = 'feedback-line ok';
        companionFeedback.textContent = `Generated QR & 6-digit code ${res.code} (copied pairing link to clipboard; valid 10 min).`;
      }
    }
  });

  btnCompanionTunnel?.addEventListener('click', async () => {
    if (typeof aura.startCompanionTunnel !== 'function') return;
    btnCompanionTunnel.disabled = true;
    try {
      if (companionState?.tunnelRunning) {
        const st = await aura.stopCompanionTunnel();
        renderCompanionStatus(st);
        if (companionFeedback) {
          companionFeedback.className = 'feedback-line ok';
          companionFeedback.textContent = 'Remote HTTPS tunnel stopped.';
        }
      } else {
        if (companionFeedback) {
          companionFeedback.className = 'feedback-line';
          companionFeedback.textContent = 'Starting user-space HTTPS tunnel (downloads cloudflared on first use, zero UAC)…';
        }
        const res = await aura.startCompanionTunnel();
        await refreshCompanionStatus();
        if (companionFeedback) {
          companionFeedback.className = res?.ok ? 'feedback-line ok' : 'feedback-line err';
          companionFeedback.textContent = res?.ok
            ? `Remote HTTPS Tunnel live: ${res.url}`
            : `Tunnel failed: ${res?.error || 'error'}`;
        }
      }
    } finally {
      btnCompanionTunnel.disabled = false;
    }
  });

  if (typeof aura.onCompanionUpdated === 'function') {
    aura.onCompanionUpdated((st) => renderCompanionStatus(st));
  }
  if (typeof aura.onCompanionFileReceived === 'function') {
    aura.onCompanionFileReceived((info) => {
      if (!info?.filename) return;
      appendChat({
        role: 'system',
        text: `📥 Received "${info.filename}" from ${info.fromDevice || 'Android'} -> ${info.localPath || 'Downloads\\MrHandy-Inbox'}`,
        source: 'File Bridge',
      });
      showStatus(`Received ${info.filename} from phone ✓`, 5000);
    });
  }
  if (typeof aura.onCompanionChatSynced === 'function') {
    aura.onCompanionChatSynced((entries) => {
      if (!Array.isArray(entries) || !entries.length) return;
      const last = entries[entries.length - 1];
      if (!last?.text) return;
      const already = persistedChat.some(
        (m) => m.role === last.role && m.text === last.text && Math.abs((m.timestamp || 0) - (last.timestamp || 0)) < 10_000
      );
      if (!already) {
        appendChat({ role: last.role, text: last.text, source: last.source || 'Synced Phone' }, { skipPersist: true });
      }
    });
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
    const ok = await copyToClipboard('qwen/qwen4-35b-a3b');
    document.getElementById('detail-lmstudio').textContent = ok
      ? 'Copied "qwen/qwen4-35b-a3b" — paste in LM Studio Discover!'
      : 'Clipboard copy failed.';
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
      selectMode.value !== settings.mode ||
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
      focusSafePopups: checkFocusSafe ? checkFocusSafe.checked : true,
      preferUiaFirst: checkUiaFirst ? checkUiaFirst.checked : true,
      learnedSkillsEnabled: checkLearnedSkills ? checkLearnedSkills.checked : true,
      commandPacks: {
        mediaAudio: packMediaAudio ? packMediaAudio.checked : true,
        timersAlarms: packTimersAlarms ? packTimersAlarms.checked : true,
        appsWindows: packAppsWindows ? packAppsWindows.checked : true,
        filesStorage: packFilesStorage ? packFilesStorage.checked : true,
        uiAutomation: packUiAutomation ? packUiAutomation.checked : true,
        webSearch: packWebSearch ? packWebSearch.checked : true,
        companionBridge: packCompanionBridge ? packCompanionBridge.checked : true,
      },
      wakeWordEnabled: checkWakeWord.checked,
      wakeWordPhrase: inputWakePhrase.value.trim() || 'Hey Handy',
      wakeWordSensitivity: (Number(rangeWakeSens?.value) || 84) / 100,
      externalProvider: selectExtProvider.value,
      externalBaseUrl: inputExtUrl.value.trim() || 'https://openrouter.ai/api/v1',
      intelligencePreset: selectIntelligencePreset ? selectIntelligencePreset.value : 'auto',
      externalFastModel: inputExtFastModel ? inputExtFastModel.value.trim() || 'openrouter/free' : 'openrouter/free',
      externalBalancedModel: inputExtBalancedModel ? inputExtBalancedModel.value.trim() : '',
      externalModel: inputExtModel.value.trim() || 'anthropic/claude-sonnet-4',
      externalDesktopModel: inputExtDesktopModel ? inputExtDesktopModel.value.trim() : '',
      externalVisionModel: inputExtVisionModel ? inputExtVisionModel.value.trim() : '',
      externalSearchModel: inputExtSearchModel ? inputExtSearchModel.value.trim() : '',
      externalImageModel: inputExtImageModel ? inputExtImageModel.value.trim() : '',
      externalAutoRoute: checkExtAutoRoute ? checkExtAutoRoute.checked : true,
      imageSaveDir: inputSaveDir.value.trim(),
      monitorMode: selectMonitorMode.value,
      deepThinkerModel: selectDeepModel.value,
      desktopAgentModel: selectDesktopModel.value,
      preferHighPrecisionImage: selectImgTier.value === 'pro',
      lmStudioBaseUrl: inputLmUrl.value.trim() || 'http://127.0.0.1:1234/v1',
      lmStudioFastModel: inputLmFastModel ? inputLmFastModel.value.trim() : '',
      lmStudioModel: inputLmModel.value.trim() || 'qwen/qwen4-35b-a3b',
      offlineVoiceName: selectOfflineVoice.value,
      offlineTtsEngine: selectOfflineTtsEngine ? selectOfflineTtsEngine.value : 'auto',
      autoSpeakTypedReplies: checkAutoSpeakTyped ? checkAutoSpeakTyped.checked : true,
      antigravityApproval: selectAgApproval.value,
      autoEscalateAntigravity: document.getElementById('select-ag-escalate')?.value || 'ask',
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
    // Revert any unsaved live appearance previews
    applyTheme(settings.theme || 'slate');
    applyAvatarAppearance(settings.avatarStyle, settings.avatarSize);
    applyPanelOpacity(settings.panelOpacity ?? 96);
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
    audio.setOfflineMode(settings.mode !== 'gemini-live');
    audio.setPttMode(settings.voiceInputMode !== 'handsfree');
    audio.setHangoverMs(pauseToleranceToMs(settings.pauseTolerance));
    applyTheme(settings.theme || 'slate');
    applyAvatarAppearance(settings.avatarStyle, settings.avatarSize);
    applyPanelOpacity(settings.panelOpacity ?? 96);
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
    speakOfflineWithUi(`Task finished. ${summary}`);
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
    speakOfflineWithUi(`${agent.title}. ${summary.slice(0, 220)}`);
  });

  aura.onWakeTriggered(async ({ phrase }) => {
    if (pttRecording || wakeTriggerInFlight) return;
    wakeTriggerInFlight = true;
    try {
      aura.wakeSetPaused(true);
      audio.interrupt();
      audio.playCue('start');
      orb.triggerFunEmote();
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
    } finally {
      wakeTriggerInFlight = false;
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

  // ==================== LIVE COUNTDOWN TIMER CHIP & ALARM (LOCAL 1Hz RENDERER TICK) ====================
  function formatClockMMSS(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  let activeTimerId = '';
  let activeTimersCache = [];
  let localTimerTickInterval = null;

  function renderTimerChipTick() {
    if (!orbTimerChip) return;
    const now = Date.now();
    const alive = activeTimersCache
      .filter((t) => (t.endsAt ? t.endsAt > now : (t.remainingSec || 0) > 0))
      .sort((a, b) => (a.endsAt || 0) - (b.endsAt || 0));

    if (!alive.length) {
      activeTimerId = '';
      orbTimerChip.classList.add('hidden');
      syncOrbExtraHeight();
      if (localTimerTickInterval) {
        clearInterval(localTimerTickInterval);
        localTimerTickInterval = null;
      }
      return;
    }

    const next = alive[0];
    activeTimerId = next.id || '';
    const remSec = next.endsAt ? Math.max(0, Math.ceil((next.endsAt - now) / 1000)) : next.remainingSec || 0;
    const extra = alive.length > 1 ? ` (+${alive.length - 1})` : '';
    orbTimerChip.textContent = `⏱ ${next.label} ${formatClockMMSS(remSec)}${extra} ✕`;
    orbTimerChip.classList.remove('hidden');
    syncOrbExtraHeight();
  }

  function applyTimersList(timers) {
    activeTimersCache = Array.isArray(timers) ? timers : [];
    renderTimerChipTick();
    if (activeTimersCache.length && !localTimerTickInterval) {
      localTimerTickInterval = setInterval(renderTimerChipTick, 1000);
    }
  }

  orbTimerChip?.addEventListener('click', async () => {
    if (!activeTimerId) return;
    await aura.cancelTimer(activeTimerId);
    showStatus('Timer cancelled', 2200);
  });

  if (typeof aura.onTimersUpdated === 'function') {
    aura.onTimersUpdated((timers) => applyTimersList(timers));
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
      speakOfflineWithUi(msg);
    });
  }

  // ==================== DRAG-AND-DROP FILE ANALYZER ON ORB & CHAT ====================
  function attachFileDropZone(targetEl, { isOrb = false } = {}) {
    if (!targetEl) return;
    let dragDepth = 0;

    targetEl.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      dragDepth += 1;
      targetEl.classList.add('drop-active');
      if (isOrb && orbDropRing) {
        orbDropRing.classList.remove('hidden');
        syncOrbExtraHeight();
      }
    });

    targetEl.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });

    targetEl.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        targetEl.classList.remove('drop-active');
        if (isOrb && orbDropRing) {
          orbDropRing.classList.add('hidden');
          syncOrbExtraHeight();
        }
      }
    });

    targetEl.addEventListener('drop', async (e) => {
      e.preventDefault();
      dragDepth = 0;
      targetEl.classList.remove('drop-active');
      if (isOrb && orbDropRing) {
        orbDropRing.classList.add('hidden');
        syncOrbExtraHeight();
      }
      const files = Array.from(e.dataTransfer?.files || []);
      if (!files.length) return;
      const first = files[0];
      const filePath =
        (typeof aura.getPathForFile === 'function' ? aura.getPathForFile(first) : '') || first.path || '';
      if (!filePath) {
        showStatus('Could not read dropped file path', 3500);
        return;
      }

      if (!isOrb) {
        setPendingChatAttachment({ filePath, name: first.name });
        showStatus(`Attached ${first.name} — type prompt & Send, or click Send to Phone`, 4000);
        chatInput?.focus();
        return;
      }

      const instruction = chatInput?.value?.trim() || '';
      if (chatInput && instruction) chatInput.value = '';

      orb.setState('thinking');
      showStatus(`Analyzing ${first.name}…`, 0);
      appendChat({ role: 'user', text: `📄 Dropped file: ${first.name}${instruction ? `\n${instruction}` : ''}`, source: 'File Drop' });
      try {
        const res = await aura.analyzeDroppedFile({ filePath, instruction });
        if (res?.ok) {
          appendChat({
            role: 'assistant',
            text: res.text,
            source: res.source || 'File Analysis',
            imageDataUrl: res.imageDataUrl,
          });
          showStatus(`Analyzed ${first.name} ✓`, 3500);
          if (currentView === 'orb') await setView('panel');
          speakOfflineWithUi(res.text);
        } else {
          orb.setState('error');
          const msg = res?.error || 'Could not analyze file.';
          appendChat({ role: 'system', text: msg, source: 'File Drop Error' });
          showStatus(msg, 4500);
        }
      } catch (err) {
        unsubStream();
        if (liveStreamEl) {
          liveStreamEl.remove();
          liveStreamEl = null;
        }
        orb.setState('error');
        const msg = String(err?.message || err);
        appendChat({ role: 'system', text: msg, source: 'File Drop Error' });
        showStatus('File analysis failed', 4500);
      }
    });
  }

  attachFileDropZone(orbStage, { isOrb: true });
  attachFileDropZone(historyPanel, { isOrb: false });

  // ==================== QUICK COMMAND PALETTE (Ctrl+K) ====================
  let cmdItems = [];
  let cmdSelectedIdx = 0;

  function buildCommandPaletteItems() {
    const items = [];
    // Voice Routines
    for (const r of Array.isArray(settings.voiceRoutines) ? settings.voiceRoutines : []) {
      items.push({
        label: `⚡ Run Routine: ${r.name}`,
        sub: r.trigger,
        tag: 'Routine',
        run: async () => {
          const res = await aura.runVoiceRoutine(r.trigger || r.name);
          showStatus(res?.text || `Ran ${r.name}`, 4000);
        },
      });
    }
    // Core Quick Actions
    items.push(
      { label: '🛠 Open The Workshop Canvas', tag: 'Action', run: () => void aura.warRoomOpen() },
      { label: '🔄 Switch AI Engine (Online / External / Local)', tag: 'Mode', run: () => void toggleMode() },
      { label: '🎙 Toggle Push-to-Talk vs Hands-Free AUTO', tag: 'Voice', run: () => void toggleVoiceInputMode() },
      { label: '👁 Toggle Continuous Screen Vision (Eye)', tag: 'Vision', run: () => void toggleContinuousEye() },
      { label: '📋 Explain My Clipboard', tag: 'Action', run: () => document.getElementById('chip-clip')?.click() },
      { label: '✨ Take Screen Snapshot & Analyze', tag: 'Vision', run: () => document.getElementById('chip-look')?.click() },
      { label: '⚙ Open Settings: Connections & MCP Hub', tag: 'Settings', run: () => void openWizard('connections') },
      { label: '⚙ Open Settings: Voice, Hotkey & Offline Piper TTS', tag: 'Settings', run: () => void openWizard('voice') },
      { label: '🧠 Open Settings: Persistent Memory & Profile', tag: 'Settings', run: () => void openWizard('memory') },
      { label: '📜 Open Settings: Internal Activity & Error Logs', tag: 'Settings', run: () => void openWizard('logs') },
      { label: '🧹 Clear Screen Highlights', tag: 'Action', run: () => void aura.clearScreenAnnotations() },
      { label: '🤖 Collapse to Floating Mr. Handy', tag: 'View', run: () => void setView('orb') }
    );
    // Cached Memories
    for (const m of cachedMemories.slice(0, 20)) {
      items.push({
        label: `🧠 Memory: ${m.title}`,
        sub: m.details,
        tag: m.category || 'Memory',
        run: () => void openWizard('memory'),
      });
    }
    return items;
  }

  function renderCommandPalette() {
    if (!cmdPaletteList) return;
    const q = (cmdPaletteInput?.value || '').trim().toLowerCase();
    const all = buildCommandPaletteItems();
    cmdItems = q
      ? all.filter((it) => `${it.label} ${it.sub || ''} ${it.tag}`.toLowerCase().includes(q))
      : all;
    cmdSelectedIdx = Math.max(0, Math.min(cmdSelectedIdx, Math.max(0, cmdItems.length - 1)));
    cmdPaletteList.innerHTML = '';

    if (!cmdItems.length && q) {
      cmdItems.push({
        label: `Ask Mr. Handy: "${cmdPaletteInput.value.trim()}"`,
        tag: 'Prompt',
        run: () => void handleTextSubmit(cmdPaletteInput.value.trim()),
      });
    } else if (q && q.length >= 3) {
      cmdItems.push({
        label: `Ask Mr. Handy: "${cmdPaletteInput.value.trim()}"`,
        tag: 'Prompt',
        run: () => void handleTextSubmit(cmdPaletteInput.value.trim()),
      });
    }
    if (!cmdItems.length) {
      cmdPaletteList.innerHTML = '<div class="helper-text" style="padding:12px">Type a command or any question for Mr. Handy…</div>';
      return;
    }
    cmdItems.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = `cmd-item${idx === cmdSelectedIdx ? ' selected' : ''}`;
      row.innerHTML = `<span>${escapeHtml(it.label)}</span><span class="cmd-item-tag">${escapeHtml(it.tag)}</span>`;
      row.addEventListener('mouseenter', () => {
        cmdSelectedIdx = idx;
        cmdPaletteList.querySelectorAll('.cmd-item').forEach((el, i) => el.classList.toggle('selected', i === idx));
      });
      row.addEventListener('click', () => {
        closeCommandPalette();
        void it.run();
      });
      cmdPaletteList.appendChild(row);
    });
  }

  function openCommandPalette() {
    if (!cmdPalette) return;
    if (currentView === 'orb') {
      void setView('panel').then(() => {
        cmdPalette.classList.remove('hidden');
        if (cmdPaletteInput) {
          cmdPaletteInput.value = '';
          cmdSelectedIdx = 0;
          renderCommandPalette();
          cmdPaletteInput.focus();
        }
      });
      return;
    }
    cmdPalette.classList.remove('hidden');
    if (cmdPaletteInput) {
      cmdPaletteInput.value = '';
      cmdSelectedIdx = 0;
      renderCommandPalette();
      cmdPaletteInput.focus();
    }
  }

  function closeCommandPalette() {
    cmdPalette?.classList.add('hidden');
  }

  cmdPalette?.addEventListener('click', (e) => {
    if (e.target === cmdPalette) closeCommandPalette();
  });
  cmdPaletteInput?.addEventListener('input', () => {
    cmdSelectedIdx = 0;
    renderCommandPalette();
  });
  cmdPaletteInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdItems.length) {
        cmdSelectedIdx = (cmdSelectedIdx + 1) % cmdItems.length;
        renderCommandPalette();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdItems.length) {
        cmdSelectedIdx = (cmdSelectedIdx - 1 + cmdItems.length) % cmdItems.length;
        renderCommandPalette();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = cmdItems[cmdSelectedIdx];
      closeCommandPalette();
      if (chosen) void chosen.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    }
  });

  window.addEventListener('keydown', (e) => {
    if ((((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.altKey && e.code === 'Space')) && !recordingHotkey) {
      e.preventDefault();
      if (cmdPalette?.classList.contains('hidden')) openCommandPalette();
      else closeCommandPalette();
    }
  });

  // Up/Down arrow last-prompt recall inside Chat input
  const sentPromptHistory = [];
  let promptRecallIdx = -1;
  chatForm?.addEventListener('submit', () => {
    const val = (chatInput?.value || '').trim();
    if (val && sentPromptHistory[sentPromptHistory.length - 1] !== val) {
      sentPromptHistory.push(val);
      if (sentPromptHistory.length > 40) sentPromptHistory.shift();
    }
    promptRecallIdx = sentPromptHistory.length;
  }, true);
  chatInput?.addEventListener('keydown', (e) => {
    if (!sentPromptHistory.length) return;
    if (e.key === 'ArrowUp' && (chatInput.selectionStart === 0 || !chatInput.value)) {
      e.preventDefault();
      promptRecallIdx = Math.max(0, (promptRecallIdx < 0 ? sentPromptHistory.length : promptRecallIdx) - 1);
      chatInput.value = sentPromptHistory[promptRecallIdx] || '';
    } else if (e.key === 'ArrowDown' && promptRecallIdx >= 0) {
      e.preventDefault();
      promptRecallIdx = Math.min(sentPromptHistory.length, promptRecallIdx + 1);
      chatInput.value = promptRecallIdx < sentPromptHistory.length ? sentPromptHistory[promptRecallIdx] : '';
    }
  });

  // Live Settings Search across all sidebar tabs
  const inputSettingsSearch = document.getElementById('input-settings-search');
  inputSettingsSearch?.addEventListener('input', () => {
    const q = inputSettingsSearch.value.trim().toLowerCase();
    const panes = wizardPanel?.querySelectorAll('.wtab-pane') || [];
    if (!q) {
      panes.forEach((p) => {
        p.classList.toggle('active', p.id === `wtab-${currentWizardTab}`);
        p.querySelectorAll('.wizard-section').forEach((sec) => { sec.style.display = ''; });
      });
      return;
    }
    panes.forEach((p) => {
      let anyMatch = false;
      p.querySelectorAll('.wizard-section').forEach((sec) => {
        const hit = sec.textContent.toLowerCase().includes(q);
        sec.style.display = hit ? '' : 'none';
        if (hit) anyMatch = true;
      });
      p.classList.toggle('active', anyMatch);
    });
  });

  // Instant debounced auto-save for toggles/selects/sliders inside Settings with "Saved ✓" badge
  const autosavePill = document.getElementById('settings-autosave-pill');
  let autosaveTimer = null;
  let autosaveHideTimer = null;
  wizardPanel?.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || t.type === 'password' || t.id === 'input-settings-search' || t.id === 'select-ext-fetched-model' || t.id === 'select-ext-price-filter') return;
    if (t.tagName !== 'INPUT' && t.tagName !== 'SELECT') return;
    if (t.type === 'text' || t.type === 'search') return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      try {
        const patch = {
          mode: selectMode.value,
          voiceInputMode: selectVoiceMode.value,
          pauseTolerance: selectPauseTolerance.value,
          voiceBrevity: selectVoiceBrevity.value,
          memoryAutoInject: checkMemoryInject.checked,
          avatarStyle: selectAvatarStyle.value,
          avatarSize: selectAvatarSize.value,
          panelOpacity: Number(rangeOpacity.value),
          mediaAutoCollapseSec: Number(rangeCollapse.value),
          launchAtStartup: checkStartup.checked,
          autoCheckUpdates: checkAutoUpdate ? checkAutoUpdate.checked : true,
          autoDownloadUpdates: checkAutoDownload ? checkAutoDownload.checked : false,
          saveChatHistory: checkSaveHistory.checked,
          mouseGrabAbort: checkMouseAbort.checked,
          localQwenWebSearch: checkQwenWeb.checked,
          smartEyeDiff: checkSmartEye.checked,
          activeAppContext: checkActiveApp.checked,
          focusSafePopups: checkFocusSafe ? checkFocusSafe.checked : true,
          preferUiaFirst: checkUiaFirst ? checkUiaFirst.checked : true,
          learnedSkillsEnabled: checkLearnedSkills ? checkLearnedSkills.checked : true,
          commandPacks: {
            mediaAudio: packMediaAudio ? packMediaAudio.checked : true,
            timersAlarms: packTimersAlarms ? packTimersAlarms.checked : true,
            appsWindows: packAppsWindows ? packAppsWindows.checked : true,
            filesStorage: packFilesStorage ? packFilesStorage.checked : true,
            uiAutomation: packUiAutomation ? packUiAutomation.checked : true,
            webSearch: packWebSearch ? packWebSearch.checked : true,
            companionBridge: packCompanionBridge ? packCompanionBridge.checked : true,
          },
          wakeWordEnabled: checkWakeWord.checked,
          externalAutoRoute: checkExtAutoRoute ? checkExtAutoRoute.checked : true,
          autoSpeakTypedReplies: checkAutoSpeakTyped ? checkAutoSpeakTyped.checked : true,
        };
        settings = await aura.updateSettings(patch);
        applyVisualPreferences();
        refreshModeBadges();
        if (autosavePill) {
          autosavePill.classList.remove('hidden');
          clearTimeout(autosaveHideTimer);
          autosaveHideTimer = setTimeout(() => autosavePill.classList.add('hidden'), 1800);
        }
      } catch {
        // non-fatal
      }
    }, 350);
  });

  async function refreshLearnedSkillsList() {
    if (!learnedSkillsListEl || typeof aura.listLearnedSkills !== 'function') return;
    try {
      const skills = await aura.listLearnedSkills();
      learnedSkillsListEl.innerHTML = '';
      if (!Array.isArray(skills) || !skills.length) {
        const empty = document.createElement('div');
        empty.style.color = '#94a3b8';
        empty.textContent = 'No custom learned skills saved yet — successful multi-step runs will offer a 1-click Save Playbook card.';
        learnedSkillsListEl.appendChild(empty);
        return;
      }
      for (const sk of skills) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:8px;background:rgba(15,23,42,0.7);border:1px solid rgba(148,163,184,0.2);';
        const info = document.createElement('div');
        info.style.cssText = 'min-width:0;flex:1;';
        const titleEl = document.createElement('div');
        titleEl.style.cssText = 'font-weight:600;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        titleEl.textContent = sk.title;
        const metaEl = document.createElement('div');
        metaEl.style.cssText = 'font-size:10.5px;color:#94a3b8;';
        metaEl.textContent = `Triggers: ${(sk.triggers || []).join(', ')} • ${sk.source || 'manual'}`;
        info.append(titleEl, metaEl);
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-ghost tiny';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          await aura.deleteLearnedSkill(sk.id);
          await refreshLearnedSkillsList();
        });
        row.append(info, delBtn);
        learnedSkillsListEl.appendChild(row);
      }
    } catch {
      // ignore
    }
  }

  function showSkillProposalInChat(proposal) {
    if (!proposal || !chatFeed) return;
    if (chatEmptyHint) chatEmptyHint.classList.add('hidden');
    const card = document.createElement('div');
    card.className = 'chat-msg system';
    card.style.borderColor = 'rgba(56, 189, 248, 0.55)';
    const hdr = document.createElement('div');
    hdr.className = 'chat-meta';
    hdr.textContent = 'Learned Skill Proposal — Save for Instant Future Reuse?';
    const body = document.createElement('div');
    body.className = 'chat-body';
    body.style.whiteSpace = 'pre-wrap';
    body.textContent = `${proposal.title}\nTriggers: ${(proposal.triggers || []).join(', ')}\n\n${proposal.instructions}`;
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:8px;margin-top:8px;';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn-accent tiny';
    saveBtn.textContent = '✓ Save Learned Skill';
    saveBtn.addEventListener('click', async () => {
      const res = await aura.saveLearnedSkill(proposal);
      btnRow.innerHTML = '';
      const msg = document.createElement('span');
      msg.style.color = res?.ok ? '#6ee7b7' : '#fca5a5';
      msg.textContent = res?.ok ? `Saved "${proposal.title}" to local skills!` : (res?.error || 'Save failed');
      btnRow.appendChild(msg);
      void refreshLearnedSkillsList();
    });
    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'btn-ghost tiny';
    dismissBtn.textContent = 'Discard';
    dismissBtn.addEventListener('click', () => card.remove());
    btnRow.append(saveBtn, dismissBtn);
    card.append(hdr, body, btnRow);
    chatFeed.appendChild(card);
    chatFeed.scrollTop = chatFeed.scrollHeight;
  }

  if (typeof aura.onSkillProposal === 'function') {
    aura.onSkillProposal((proposal) => showSkillProposalInChat(proposal));
  }

  // ⚡ Answer Now (Faster) — cancel slow Deep Thinker & immediately fall back to Hydrogen / Flash
  btnAnswerNow?.addEventListener('click', async () => {
    if (typeof aura.answerNow !== 'function') return;
    btnAnswerNow.disabled = true;
    btnAnswerNow.textContent = 'Switching…';
    try {
      await aura.answerNow();
    } finally {
      btnAnswerNow.disabled = false;
      btnAnswerNow.textContent = '⚡ Answer Now (Faster)';
    }
  });

  if (typeof aura.onDeepThinkActive === 'function') {
    aura.onDeepThinkActive((info) => {
      if (!deepThinkBar) return;
      if (info && info.active) {
        if (deepThinkBarText) {
          deepThinkBarText.textContent = `Deep Thinker (${info.model || 'Carbon'}) working…`;
        }
        deepThinkBar.classList.remove('hidden');
      } else {
        deepThinkBar.classList.add('hidden');
      }
    });
  }

  // Proactive MCP Setup Offer in chat when user asks to control an unconnected MCP-capable app
  function showMcpSetupOfferInChat(offer) {
    if (!offer || !chatFeed) return;
    if (chatEmptyHint) chatEmptyHint.classList.add('hidden');
    const card = document.createElement('div');
    card.className = 'chat-msg system';
    card.style.borderColor = 'rgba(56, 189, 248, 0.55)';
    const hdr = document.createElement('div');
    hdr.className = 'chat-meta';
    hdr.textContent = `✨ Faster Direct Control Available — ${offer.appName}`;
    const body = document.createElement('div');
    body.className = 'chat-body';
    body.textContent = `${offer.tagline || `Connect ${offer.appName} via MCP for fast, reliable direct control instead of clicking through the UI.`} Would you like me to set up the ${offer.appName} MCP connection for you?`;
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;';
    const setupBtn = document.createElement('button');
    setupBtn.type = 'button';
    setupBtn.className = 'btn-accent tiny';
    setupBtn.textContent = `✨ Set Up ${offer.appName} MCP`;
    setupBtn.addEventListener('click', async () => {
      await openWizard('connections');
      await runGuidedMcpSetup(offer.presetId);
    });
    const clickBtn = document.createElement('button');
    clickBtn.type = 'button';
    clickBtn.className = 'btn-ghost tiny';
    clickBtn.textContent = 'Click UI Anyway';
    clickBtn.addEventListener('click', async () => {
      card.remove();
      if (offer.originalTask) {
        await handleUserPrompt(`just click the UI directly: ${offer.originalTask}`, { fromTyped: true });
      }
    });
    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'btn-ghost tiny';
    dismissBtn.textContent = 'Dismiss';
    dismissBtn.addEventListener('click', () => card.remove());
    btnRow.append(setupBtn, clickBtn, dismissBtn);
    card.append(hdr, body, btnRow);
    chatFeed.appendChild(card);
    chatFeed.scrollTop = chatFeed.scrollHeight;
  }

  if (typeof aura.onMcpSetupOffer === 'function') {
    aura.onMcpSetupOffer((offer) => showMcpSetupOfferInChat(offer));
  }

  btnSkillResearch?.addEventListener('click', async () => {
    const topic = (inputSkillResearchTopic?.value || '').trim();
    if (!topic || typeof aura.researchAndDraftSkill !== 'function') return;
    btnSkillResearch.disabled = true;
    btnSkillResearch.textContent = 'Researching…';
    try {
      const res = await aura.researchAndDraftSkill(topic);
      if (res?.ok && res.proposal) {
        if (inputSkillResearchTopic) inputSkillResearchTopic.value = '';
        await setView('panel');
        showSkillProposalInChat(res.proposal);
      } else {
        showStatus(res?.error || 'Could not research skill', 3500);
      }
    } finally {
      btnSkillResearch.disabled = false;
      btnSkillResearch.textContent = 'Research & Draft';
    }
  });

  // Load persisted background agents, timers & memory pending count on boot
  renderAgentsList(await aura.listAgents());
  if (typeof aura.listTimers === 'function') {
    applyTimersList(await aura.listTimers());
  }
  void refreshMemoryList(true);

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
