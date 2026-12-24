import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-audit-'));
const electronStub = {
  app: { getPath: () => tmpUserData },
  shell: { openExternal: async () => {}, openPath: async () => '' },
  BrowserWindow: class {},
  Notification: class {
    static isSupported() { return false; }
    show() {}
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s) => Buffer.from(s, 'utf8'),
    decryptString: (b) => b.toString('utf8'),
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
const { atomicWriteFileAsync, atomicWriteFileSync, flushPendingWritesSync } = req(
  path.resolve('dist/electron/services/atomicStore.js')
);
const { SettingsStore } = req(path.resolve('dist/electron/services/settingsStore.js'));
const { TimerManager } = req(path.resolve('dist/electron/services/timerManager.js'));
const { tryInstantFastPath } = req(path.resolve('dist/electron/services/quickActions.js'));
const { WarRoomManager } = req(path.resolve('dist/electron/services/warRoomManager.js'));
const { BackgroundAgentManager } = req(path.resolve('dist/electron/services/backgroundAgents.js'));
const { MemoryStore } = req(path.resolve('dist/electron/services/memoryStore.js'));

async function runAuditTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  }

  console.log('\nMr. Handy v0.9.0-alpha.6 — Functional Audit Regression Suite\n');

  await test('A5: Unnamed timer cancel clarifies with 2+ timers, cancels lone timer, requires explicit all', async () => {
    const tm = new TimerManager();
    tm.add(300, 'Tea');
    tm.add(600, 'Pizza');
    const amb = await tryInstantFastPath('cancel my timer', {}, () => {}, { timerManager: tm });
    assert.equal(amb.handled, true);
    assert.match(amb.text || '', /cancel all timers/i);
    assert.equal(tm.list().length, 2);

    const all = await tryInstantFastPath('cancel all timers', {}, () => {}, { timerManager: tm });
    assert.equal(all.handled, true);
    assert.equal(tm.list().length, 0);

    tm.add(300, 'Solo');
    const lone = await tryInstantFastPath('cancel my timer', {}, () => {}, { timerManager: tm });
    assert.equal(lone.handled, true);
    assert.equal(tm.list().length, 0);
    tm.shutdown();
  });

  await test('A6 & A7: Rejects 21st timer without dropping existing; restores <1s timers on restart', () => {
    const tm = new TimerManager();
    tm.cancel('all');
    for (let i = 1; i <= 20; i++) tm.add(600 + i, `T${i}`);
    const idsBefore = tm.list().map((t) => t.id);
    assert.throws(() => tm.add(10, 'Overflow'), /Maximum of 20/i);
    assert.deepEqual(tm.list().map((t) => t.id), idsBefore);
    tm.cancel('all');
    tm.shutdown();

    // Write a persisted timer with 800ms left and verify reload keeps it!
    const timersFile = path.join(tmpUserData, 'mr-handy-timers.json');
    fs.writeFileSync(
      timersFile,
      JSON.stringify([{ id: 'short-1', label: 'Soon', durationSec: 10, endsAt: Date.now() + 800 }]),
      'utf8'
    );
    const tm2 = new TimerManager();
    assert.equal(tm2.list().length, 1);
    assert.equal(tm2.list()[0].id, 'short-1');
    tm2.cancel('all');
    tm2.shutdown();
  });

  await test('A8, A11, A16: Timer extend/snooze distinguishes "add a 2 minute timer" vs "extend tea by 2 minutes" vs "snooze rice"', async () => {
    const tm = new TimerManager();
    tm.cancel('all');
    tm.add(300, 'Toast');

    // "add a 2 minute timer" must CREATE a new timer, NOT extend Toast!
    const addNew = await tryInstantFastPath('add a 2 minute timer', {}, () => {}, { timerManager: tm });
    assert.equal(addNew.handled, true);
    assert.equal(tm.list().length, 2, 'Should have Toast + new 2m timer');

    tm.add(180, 'Tea');
    const extTea = await tryInstantFastPath('extend tea by 2 minutes', {}, () => {}, { timerManager: tm });
    assert.equal(extTea.handled, true);
    assert.match(extTea.text || '', /Extended your "Tea"/i);

    tm.add(180, 'Rice');
    const snoozeRice = await tryInstantFastPath('snooze rice', {}, () => {}, { timerManager: tm });
    assert.equal(snoozeRice.handled, true);
    assert.match(snoozeRice.text || '', /Extended your "Rice"/i);

    const noMatch = await tryInstantFastPath('extend phantom by 2 minutes', {}, () => {}, { timerManager: tm });
    assert.equal(noMatch.handled, true);
    assert.match(noMatch.text || '', /No active timer matched/i);
    assert.equal(tm.list().length, 4, 'Must not silently create a timer on failed extend');

    tm.cancel('all');
    tm.shutdown();
  });

  await test('A2, A3, A4, A15: WarRoom board delete guard, stale clear guard, 40-card/25-board caps, open persistence', () => {
    const wr = new WarRoomManager();
    wr.pinCard({ kind: 'note', title: 'Keep Me', content: 'Safe' });
    const origId = wr.getState().activeBoardId;

    // A2: Deleting nonexistent ID with 1 board must NOT clear surviving board
    wr.deleteBoard('nonexistent-id');
    assert.equal(wr.list().length, 1);
    wr.deleteBoard(origId);
    assert.equal(wr.list().length, 1, 'Last surviving board must be protected');

    // A3: Clearing a stale/absent board ID returns false and leaves active board untouched
    assert.equal(wr.clear('wrong-board-id'), false);
    assert.equal(wr.list().length, 1);

    // A4: 41st card rejected without discarding existing cards
    for (let i = 2; i <= 40; i++) wr.pinCard({ kind: 'note', title: `C${i}`, content: 'x' });
    assert.throws(() => wr.pinCard({ kind: 'note', title: 'C41', content: 'overflow' }), /full/i);
    assert.equal(wr.list().length, 40);

    // A15: switchOrCreateBoard(quiet=false) persists immediately (as called by open())
    wr.switchOrCreateBoard('Persisted Project', false);
    flushPendingWritesSync();
    const wrReload = new WarRoomManager();
    assert.equal(wrReload.getState().boards.some((b) => b.name === 'Persisted Project'), true);

    // A4: 26th board rejected
    for (let i = wrReload.getState().boards.length; i < 25; i++) {
      wrReload.createBoard(`B${i}`);
    }
    assert.throws(() => wrReload.createBoard('Board26'), /Maximum of 25/i);
    wr.shutdown();
    wrReload.shutdown();
  });

  await test('S1, S2, S3, S6: atomicStore generation guard, exit flush, clearHistory & rapid mergeRemoteHistory', async () => {
    const f = path.join(tmpUserData, 'race.json');
    const pOld = atomicWriteFileAsync(f, '{"v":"old"}');
    atomicWriteFileSync(f, '{"v":"new"}');
    await pOld;
    assert.equal(fs.readFileSync(f, 'utf8'), '{"v":"new"}', 'Older async write must never clobber newer sync write');

    const f2 = path.join(tmpUserData, 'flush.json');
    void atomicWriteFileAsync(f2, '{"flushed":true}');
    flushPendingWritesSync();
    assert.equal(fs.readFileSync(f2, 'utf8'), '{"flushed":true}');

    const ss = new SettingsStore();
    ss.saveHistory([{ role: 'user', text: 'First', timestamp: 1000 }]);
    ss.clearHistory();
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(ss.loadHistory(), [], 'Cleared history must not resurrect');

    // Back-to-back merges without awaiting disk I/O must retain BOTH messages
    ss.mergeRemoteHistory([{ role: 'user', text: 'Msg A', timestamp: 2000 }]);
    ss.mergeRemoteHistory([{ role: 'assistant', text: 'Msg B', timestamp: 8000 }]);
    const hist = ss.loadHistory();
    assert.equal(hist.some((m) => m.text === 'Msg A'), true);
    assert.equal(hist.some((m) => m.text === 'Msg B'), true);
  });

  await test('A9 & A10: BackgroundAgentManager protects 50 active workers and re-arms paused watcher on manual run', async () => {
    const ss = new SettingsStore();
    const ms = new MemoryStore(path.join(tmpUserData, 'mem-ba'));
    const wr = new WarRoomManager();
    const ba = new BackgroundAgentManager(ss, ms, wr);

    // Stub executeAgent so test runs deterministically without hitting live LLM
    ba.executeAgent = async (id) => {
      const a = ba.list().find((x) => x.id === id);
      if (a) a.runCount += 1;
    };

    const w = ba.create({ kind: 'watcher', title: 'Watch Deals', prompt: 'deals', intervalMinutes: 15 });
    ba.togglePause(w.id);
    assert.equal(ba.timers.has(w.id), false);
    await ba.runNow(w.id);
    assert.equal(ba.timers.has(w.id), true, 'Paused watcher must re-arm its recurring timeout on manual runNow');

    // Fill to 50 active reminders & verify 51st is rejected without killing any active reminder
    for (let i = 0; i < 49; i++) {
      ba.create({ kind: 'reminder', title: `R${i}`, prompt: 'ping', delayMinutes: 30 });
    }
    assert.throws(() => ba.create({ kind: 'reminder', title: 'R51', prompt: 'overflow', delayMinutes: 30 }), /Maximum of 50/i);
    assert.equal(ba.list().length, 50);

    ba.shutdown();
    wr.shutdown();
  });

  await test('S4 & S5: Both MCP servers survive JSON null frames and keep serving ping', async () => {
    async function probeMcp(scriptPath) {
      return new Promise((resolve, reject) => {
        const proc = spawn(process.execPath, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
        let buf = '';
        const lines = [];
        const timer = setTimeout(() => {
          proc.kill();
          reject(new Error(`MCP server timed out: ${scriptPath}`));
        }, 5000);

        proc.stdout.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          let idx;
          while ((idx = buf.indexOf('\n')) !== -1) {
            const l = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (l) lines.push(JSON.parse(l));
          }
          if (lines.some((m) => m.id === 42)) {
            clearTimeout(timer);
            proc.kill();
            resolve(lines);
          }
        });
        proc.on('exit', (code) => {
          if (!lines.some((m) => m.id === 42)) {
            clearTimeout(timer);
            reject(new Error(`MCP server exited early (${code}): ${scriptPath}`));
          }
        });
        proc.stdin.write('null\n');
        proc.stdin.write('{"jsonrpc":"2.0","id":42,"method":"ping"}\n');
      });
    }

    const r1 = await probeMcp(path.resolve('mcp-lmstudio/server.mjs'));
    assert.equal(r1.some((m) => m.error?.code === -32600), true);
    assert.equal(r1.some((m) => m.id === 42 && m.result), true);

    const r2 = await probeMcp(path.resolve('mcp-android/server.mjs'));
    assert.equal(r2.some((m) => m.error?.code === -32600), true);
    assert.equal(r2.some((m) => m.id === 42 && m.result), true);
  });

  console.log(`\nAll ${passed} audit regression tests passed!\n`);
  fs.rmSync(tmpUserData, { recursive: true, force: true });
}

runAuditTests().catch((err) => {
  console.error('AUDIT TEST FAILED:', err);
  fs.rmSync(tmpUserData, { recursive: true, force: true });
  process.exit(1);
});
