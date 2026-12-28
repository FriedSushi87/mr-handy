import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';

// Minimal Electron stub so compiled services can be unit-tested cleanly in plain Node.js
const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-test-'));
const openedUrls = [];
const electronStub = {
  app: { getPath: () => tmpUserData },
  shell: {
    openExternal: async (u) => {
      openedUrls.push(u);
    },
  },
  Notification: class {
    static isSupported() {
      return false;
    }
    show() {}
  },
  clipboard: { readText: () => '', writeText: () => {}, readImage: () => ({ isEmpty: () => true }) },
  desktopCapturer: { getSources: async () => [] },
  screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getPrimaryDisplay: () => ({ id: 1 }) },
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  return origLoad.apply(this, arguments);
};

const req = Module.createRequire(import.meta.url);
const { parseTimerDurationSeconds, tryInstantFastPath } = req(
  path.resolve('dist/electron/services/quickActions.js')
);
const { prepareForSpeech } = req(path.resolve('dist/electron/services/neuralTts.js'));
const { MemoryStore } = req(path.resolve('dist/electron/services/memoryStore.js'));
const { TimerManager } = req(path.resolve('dist/electron/services/timerManager.js'));
const { uiaWorker } = req(path.resolve('dist/electron/services/uiaEngine.js'));
const linuxAdapter = req(path.resolve('dist/electron/services/linuxAdapter.js'));

// Stub OS calls inside uiaWorker (Windows) and linuxAdapter (Linux) so unit tests never touch real OS audio/keys
const workerCalls = [];
const linuxCalls = [];
uiaWorker.tapVirtualKey = async (vk, count) => {
  workerCalls.push({ fn: 'tapVirtualKey', vk, count });
};
uiaWorker.setMasterMute = async (mute) => {
  workerCalls.push({ fn: 'setMasterMute', mute });
  return { ok: true, muted: mute };
};
uiaWorker.controlAppAudio = async (app, opts) => {
  workerCalls.push({ fn: 'controlAppAudio', app, opts });
  return { ok: true, matched: [app], sessions: [`${app}:100%:muted`] };
};
const origRunLinuxQuickSystemAction = linuxAdapter.runLinuxQuickSystemAction;
linuxAdapter.runLinuxQuickSystemAction = async (action, target, level) => {
  linuxCalls.push({ action, target, level });
  if (action === 'media_next') return { ok: true, message: 'Skipped ahead to the next track.' };
  if (action === 'volume_up') return { ok: true, message: 'Turned the volume up.' };
  if (action === 'volume_mute_off') return { ok: true, message: 'Audio unmuted.' };
  if (action === 'mute_app') return { ok: true, message: `Muted ${target || 'app'}.` };
  if (action === 'launch_app' || action === 'open_url') {
    return origRunLinuxQuickSystemAction(action, target, level);
  }
  return { ok: true, message: `Executed ${action}.` };
};

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  }

  console.log('\nMr. Handy v0.9.0-alpha.5 — Automated Core Verification\n');

  await test('Timer parser handles natural & hyphenated phrases', () => {
    const p1 = parseTimerDurationSeconds('Set a 12-minute pizza timer');
    assert.equal(p1?.seconds, 720);
    assert.equal(p1?.label.toLowerCase(), 'pizza');

    const p2 = parseTimerDurationSeconds('Remind me in 10 minutes to check the oven');
    assert.equal(p2?.seconds, 600);

    const p3 = parseTimerDurationSeconds('5 minute timer');
    assert.equal(p3?.seconds, 300);

    const p4 = parseTimerDurationSeconds('Set a 1 hour and 30 minutes roast timer');
    assert.equal(p4?.seconds, 5400);

    const p5 = parseTimerDurationSeconds('timer 25 minutes focus');
    assert.equal(p5?.seconds, 1500);
    assert.equal(p5?.label.toLowerCase(), 'focus');
  });

  await test('TimerManager extend() adds minutes cleanly', () => {
    const tm = new TimerManager();
    const added = tm.add(300, 'Pizza');
    const ext = tm.extend('Pizza', 300);
    assert.ok(ext);
    assert.ok(ext.remainingSec >= 595 && ext.remainingSec <= 605);
    tm.cancel('all');
    tm.shutdown();
  });

  await test('Focus Mode routine actually starts its 25-minute timer & reports skipped steps', async () => {
    const tm = new TimerManager();
    const routines = [
      { id: 'r1', name: 'Focus Mode', trigger: 'focus mode', steps: ['pause music', 'timer 25 minutes focus'] },
      { id: 'r2', name: 'Bad Routine', trigger: 'bad routine', steps: ['ask: summarize news'] },
    ];
    const r1 = await tryInstantFastPath('Focus Mode', {}, () => {}, { timerManager: tm, routines });
    assert.equal(r1.handled, true);
    assert.equal(tm.list().length, 1);
    assert.ok(tm.list()[0].remainingSec > 1400);

    const r2 = await tryInstantFastPath('Bad Routine', {}, () => {}, { timerManager: tm, routines });
    assert.equal(r2.handled, true);
    assert.match(r2.text || '', /skipped/i);
    tm.cancel('all');
    tm.shutdown();
  });

  await test('"Play the next song" skips media instead of searching Spotify', async () => {
    workerCalls.length = 0;
    linuxCalls.length = 0;
    const res = await tryInstantFastPath('Play the next song', { musicService: 'Spotify' }, () => {});
    assert.equal(res.handled, true);
    assert.match(res.text || '', /skipped ahead/i);
    if (process.platform === 'linux') {
      assert.equal(linuxCalls.some((c) => c.action === 'media_next'), true);
    } else {
      assert.equal(workerCalls.some((c) => c.fn === 'tapVirtualKey' && c.vk === 0xb0), true);
    }
  });

  await test('"Turn up the volume", "Unmute", "Mute Discord", and "Open YouTube" hit instant fast-path', async () => {
    workerCalls.length = 0;
    linuxCalls.length = 0;
    openedUrls.length = 0;

    const vUp = await tryInstantFastPath('Turn up the volume', {}, () => {});
    assert.equal(vUp.handled, true);
    if (process.platform === 'linux') {
      assert.equal(linuxCalls.some((c) => c.action === 'volume_up'), true);
    } else {
      assert.equal(workerCalls.some((c) => c.fn === 'tapVirtualKey' && c.vk === 0xaf), true);
    }

    const unmute = await tryInstantFastPath('Unmute', {}, () => {});
    assert.equal(unmute.handled, true);
    if (process.platform === 'linux') {
      assert.equal(linuxCalls.some((c) => c.action === 'volume_mute_off'), true);
    } else {
      assert.equal(workerCalls.some((c) => c.fn === 'setMasterMute' && c.mute === false), true);
    }

    const muteDiscord = await tryInstantFastPath('Mute Discord', {}, () => {});
    assert.equal(muteDiscord.handled, true);
    if (process.platform === 'linux') {
      assert.equal(linuxCalls.some((c) => c.action === 'mute_app' && c.target === 'discord'), true);
    } else {
      assert.equal(workerCalls.some((c) => c.fn === 'controlAppAudio' && c.app === 'discord' && c.opts.mute === true), true);
    }

    const yt = await tryInstantFastPath('Open YouTube', {}, () => {});
    assert.equal(yt.handled, true);
    assert.equal(openedUrls.includes('https://www.youtube.com'), true);
  });

  await test('prepareForSpeech strips Spotify URIs and summarizes long hourly weather lists', () => {
    const sp = prepareForSpeech('Right away, sir! Opened "Ott" in Spotify (spotify:artist:4ptP0tV3C4F8cJMkWzdtXv).');
    assert.doesNotMatch(sp, /spotify:/i);
    assert.doesNotMatch(sp, /4ptP0t/);

    const hourly = `Here is the hourly temperature forecast for Tallahassee over the next 12 hours:

* **10:00 PM:** 44°F *(Feels like 43°F, Partly cloudy)*
* **11:00 PM:** 43°F *(Feels like 41°F, Scattered clouds)*
* **12:00 AM:** 42°F *(Feels like 40°F, Mostly clear)*
* **1:00 AM:** 41°F *(Feels like 39°F, Mostly clear)*
* **2:00 AM:** 41°F *(Feels like 38°F, Mostly clear)*

A rather crisp, chilly night ahead, sir—do stay warm!`;

    const spoken = prepareForSpeech(hourly);
    assert.doesNotMatch(spoken, /11:00 PM/);
    assert.doesNotMatch(spoken, /\*\*/);
    assert.match(spoken, /Tallahassee/);
    assert.match(spoken, /crisp, chilly night/);
    assert.match(spoken, /Full details are on your screen/i);
  });

  await test('MemoryStore tombstones block resurrection & profile timestamps prevent stale overwrites', () => {
    const memDir = path.join(tmpUserData, 'mem-test');
    const store = new MemoryStore(memDir);
    store.updateProfile({ location: 'Tallahassee, FL' });
    const entry = store.upsert({ title: 'Temp Fact', details: 'Old detail', category: 'note' });
    assert.equal(store.remove(entry.id), true);

    // Remote device sends back stale cached copy of the deleted memory & older profile
    const mergeRes = store.mergeFromRemote({
      profile: { location: 'Old City' },
      profileTimestamps: { location: Date.now() - 60_000 },
      memories: [{ id: entry.id, title: 'Temp Fact', details: 'Old detail', category: 'note', updatedAt: entry.updatedAt }],
    });
    assert.equal(store.list().length, 0, 'Deleted memory must NOT resurrect');
    assert.equal(store.getProfile().location, 'Tallahassee, FL', 'Stale remote profile must NOT overwrite newer PC profile');
    assert.equal(mergeRes.profileUpdated, false);
  });

  console.log(`\nAll ${passed} tests passed!\n`);
  fs.rmSync(tmpUserData, { recursive: true, force: true });
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  fs.rmSync(tmpUserData, { recursive: true, force: true });
  process.exit(1);
});
