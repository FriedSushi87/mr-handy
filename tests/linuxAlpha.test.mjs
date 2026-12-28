/**
 * Mr. Handy Linux Alpha — Linux Adapter, PipeWire/PulseAudio Per-App Audio Parser,
 * App Alias Resolution & Packaging Guard Suite (Zero Impact on Windows Build)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-linux-'));
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getPath: () => tmpDir },
      shell: { openExternal: async () => {} },
      globalShortcut: { register: () => true, unregister: () => {} },
    };
  }
  return origLoad.apply(this, arguments);
};

const require = createRequire(import.meta.url);
const {
  parsePactlSinkInputs,
  resolveLinuxAppCandidates,
  getLinuxSystemVitals,
} = require('../dist/electron/services/linuxAdapter.js');

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`  FAIL  ${name}\n        ${err?.stack || err}`);
  }
}

console.log('\nMr. Handy Linux Alpha — Adapter & Packaging Suite\n');

await test('parsePactlSinkInputs extracts exact PulseAudio/PipeWire stream IDs for per-app mute/volume', () => {
  const sample = `
Sink Input #41
\tDriver: PipeWire
\tProperties:
\t\tapplication.name = "Spotify"
\t\tapplication.process.binary = "spotify"

Sink Input #57
\tDriver: PipeWire
\tProperties:
\t\tapplication.name = "Discord"
\t\tapplication.process.binary = "Discord"

Sink Input #63
\tDriver: PipeWire
\tProperties:
\t\tapplication.name = "Chromium"
\t\tmedia.name = "Discord Voice"
`;
  assert.deepEqual(parsePactlSinkInputs(sample, 'discord'), ['57', '63']);
  assert.deepEqual(parsePactlSinkInputs(sample, 'spotify'), ['41']);
  assert.deepEqual(parsePactlSinkInputs(sample, 'vlc'), []);
});

await test('resolveLinuxAppCandidates maps everyday app names to Linux binaries cleanly', () => {
  assert.ok(resolveLinuxAppCandidates('VS Code').includes('code'));
  assert.ok(resolveLinuxAppCandidates('Chrome').includes('google-chrome'));
  assert.ok(resolveLinuxAppCandidates('Discord').includes('discord'));
  assert.ok(resolveLinuxAppCandidates('Files').includes('nautilus'));
  assert.deepEqual(resolveLinuxAppCandidates('photocraft.exe'), ['photocraft']);
});

await test('getLinuxSystemVitals returns valid RAM/CPU telemetry without PowerShell', async () => {
  const v = await getLinuxSystemVitals();
  assert.ok(v.ramTotalGb > 0);
  assert.ok(v.ramPct >= 0 && v.ramPct <= 100);
  assert.ok(v.summary.includes('RAM'));
});

await test('package.json defines Linux AppImage + portable tar.gz + deb targets without altering Windows build targets', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.equal(pkg.scripts['dist'], 'npm run build && electron-builder --win');
  assert.equal(pkg.scripts['dist:portable'], 'npm run build && electron-builder --win portable');
  assert.equal(pkg.scripts['dist:linux'], 'npm run build && electron-builder --linux');
  assert.equal(pkg.scripts['dist:linux:portable'], 'npm run build && electron-builder --linux tar.gz AppImage');
  assert.ok(Array.isArray(pkg.build.win.target) && pkg.build.win.target.length === 2);
  const linuxTargets = pkg.build.linux.target.map((t) => t.target);
  assert.deepEqual(linuxTargets, ['AppImage', 'tar.gz', 'deb']);
});

await test('Docker support files exist with Companion Bridge port 17892, persistent /data, and headless + desktop modes', () => {
  const dockerfile = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
  const compose = fs.readFileSync(path.resolve('docker-compose.yml'), 'utf8');
  const entrypoint = fs.readFileSync(path.resolve('docker/entrypoint.sh'), 'utf8');
  const dockerignore = fs.readFileSync(path.resolve('.dockerignore'), 'utf8');

  assert.ok(dockerfile.includes('EXPOSE 17892'));
  assert.ok(dockerfile.includes('MR_HANDY_DATA_DIR=/data'));
  assert.ok(dockerfile.includes('xvfb'));
  assert.ok(compose.includes('mr-handy-headless'));
  assert.ok(compose.includes('mr-handy-desktop'));
  assert.ok(compose.includes('17892:17892'));
  assert.ok(entrypoint.includes('--companion-pair'));
  assert.ok(entrypoint.includes('xvfb-run'));
  assert.ok(dockerignore.includes('android-companion'));
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
fs.rmSync(tmpDir, { recursive: true, force: true });
if (failed.length > 0) process.exit(1);
