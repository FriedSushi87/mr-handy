import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-alpha7-'));
const electronStub = {
  app: { getPath: () => tmpUserData },
  shell: { openExternal: async () => {} },
  Notification: class { static isSupported() { return false; } show() {} },
  clipboard: { readText: () => '', writeText: () => {}, readImage: () => ({ isEmpty: () => true }) },
  desktopCapturer: { getSources: async () => [] },
  screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getPrimaryDisplay: () => ({ id: 1 }) },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  return origLoad.apply(this, arguments);
};

const require = Module.createRequire(import.meta.url);
const { selectExternalModelForPrompt, promptMayNeedExternalTools } = require('../dist/electron/services/router.js');
const {
  setLearnedSkillsDir,
  listLearnedSkills,
  saveLearnedSkill,
  deleteLearnedSkill,
  distillSkillDraftFromTrace,
  loadRelevantMicroSkills,
} = require('../dist/electron/services/skillLoader.js');
const { tryInstantFastPath } = require('../dist/electron/services/quickActions.js');
const { TimerManager } = require('../dist/electron/services/timerManager.js');

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test('6-role External Provider Parity routes Fast, Smart, Vision, Desktop, Search, and Image slots', () => {
  const base = {
    fastModel: 'google/gemini-3.5-flash-lite',
    smartModel: 'anthropic/claude-sonnet-4',
    desktopModel: 'openai/gpt-5',
    visionModel: 'google/gemini-3.8-flash',
    searchModel: 'perplexity/sonar',
    imageModel: 'openai/gpt-image-1',
    autoRoute: true,
  };
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'Hey how are you?' }), {
    model: 'google/gemini-3.5-flash-lite',
    tier: 'Fast',
  });
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'Refactor this TypeScript algorithm' }), {
    model: 'anthropic/claude-sonnet-4',
    tier: 'Balanced',
  });
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'Think deeper and prove this theorem' }), {
    model: 'anthropic/claude-sonnet-4',
    tier: 'Smart',
  });
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'Look at my screen please', includeScreen: true }), {
    model: 'google/gemini-3.8-flash',
    tier: 'Vision',
  });
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'Click the submit button and automate this form' }), {
    model: 'openai/gpt-5',
    tier: 'Desktop',
  });
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'What is the latest news today?' }), {
    model: 'perplexity/sonar',
    tier: 'Search',
  });
  assert.deepEqual(selectExternalModelForPrompt({ ...base, prompt: 'draw', forceRole: 'Image' }), {
    model: 'openai/gpt-image-1',
    tier: 'Image',
  });
});

test('Smart tool gating skips heavy tool schemas for pure general knowledge prompts', () => {
  assert.equal(promptMayNeedExternalTools('Why is the sky blue?'), false);
  assert.equal(promptMayNeedExternalTools('Explain quantum entanglement simply'), false);
  assert.equal(promptMayNeedExternalTools('Tell me a witty British joke'), false);
  assert.equal(promptMayNeedExternalTools('Mute Discord on my PC'), true);
  assert.equal(promptMayNeedExternalTools('Set a 10 minute timer for pasta'), true);
  assert.equal(promptMayNeedExternalTools('Play Ott on Spotify'), true);
});

test('Learned Skill Library persists Markdown playbooks, matches triggers, distills traces, and deletes cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-skills-'));
  try {
    setLearnedSkillsDir(tmpDir);
    assert.equal(listLearnedSkills().length, 0);

    const draft = distillSkillDraftFromTrace(
      'Switch OBS Studio to Gaming Scene',
      ['App(mode="switch", name="OBS")', 'BatchActions(click_text="Gaming Scene")'],
      'OBS supports scene hotkeys.'
    );
    assert.ok(draft);
    assert.ok(draft.triggers.includes('obs'));

    const saved = saveLearnedSkill(draft);
    assert.equal(saved.ok, true);
    assert.equal(listLearnedSkills().length, 1);

    const injected = loadRelevantMicroSkills('Please switch OBS to the gaming scene', { includeLearned: true });
    assert.match(injected, /Learned Skill: Switch OBS Studio to Gaming Scene/);

    const skipped = loadRelevantMicroSkills('Please switch OBS to the gaming scene', { includeLearned: false });
    assert.doesNotMatch(skipped, /Learned Skill:/);

    assert.equal(deleteLearnedSkill(saved.skill.id).ok, true);
    assert.equal(listLearnedSkills().length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Command Pack Toggles cleanly gate fast-path timer interception when timersAlarms is false', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-packs-'));
  try {
    const tm = new TimerManager(tmpDir);
    const disabled = await tryInstantFastPath('set a 5 minute pizza timer', {}, () => {}, {
      timerManager: tm,
      commandPacks: { timersAlarms: false },
    });
    assert.equal(disabled.handled, false);
    assert.equal(tm.list().length, 0);

    const enabled = await tryInstantFastPath('set a 5 minute pizza timer', {}, () => {}, {
      timerManager: tm,
      commandPacks: { timersAlarms: true },
    });
    assert.equal(enabled.handled, true);
    assert.equal(tm.list().length, 1);
    tm.shutdown();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

let failed = 0;
console.log('\nMr. Handy v0.9.0-alpha.7 — Speed, Parity, Toggles & Learned Skills Suite\n');
for (const t of tests) {
  try {
    await t.fn();
    console.log(`  PASS  ${t.name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${t.name}`);
    console.error(`        ${err?.stack || err}`);
  }
}
if (failed > 0) {
  console.error(`\n${failed} test(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${tests.length} alpha.7 tests passed!\n`);
