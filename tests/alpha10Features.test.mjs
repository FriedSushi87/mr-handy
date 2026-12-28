/**
 * Mr. Handy v0.9.0-alpha.10 — 7-Day Weather Parsing, Letta/Mem0/Graphiti SQLite FTS5 Memory,
 * Auto-Escalating Antigravity Mission Scope & Vercel Agent Desktop/Browser Presets Suite
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-alpha10-'));
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getPath: () => tmpDir },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(`MOCKENC:${s}`, 'utf8'),
        decryptString: (b) => b.toString('utf8').replace(/^MOCKENC:/, ''),
      },
      shell: { openExternal: async () => {} },
      clipboard: { readText: () => '', writeText: () => {} },
    };
  }
  return origLoad.apply(this, arguments);
};

const require = createRequire(import.meta.url);
const { extractWeatherLocation } = require('../dist/electron/services/mediaAndSearch.js');
const { MemoryStore } = require('../dist/electron/services/memoryStore.js');
const { parseReconcileOpsJson } = require('../dist/electron/services/memoryReconciler.js');
const { intentClassifier } = require('../dist/electron/services/intentClassifier.js');
const { MCP_APP_PRESETS } = require('../dist/electron/services/mcpHub.js');
const { SettingsStore } = require('../dist/electron/services/settingsStore.js');
const { sanitizeGeminiMcpSchema } = require('../dist/electron/services/geminiLiveManager.js');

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

console.log('\nMr. Handy v0.9.0-alpha.10 — 7-Day Weather, Archival Memory & Antigravity Auto-Escalation Suite\n');

await test('extractWeatherLocation strips tomorrow/dates/rain phrases and falls back to saved profile location', () => {
  assert.equal(extractWeatherLocation('What is the weather in Tallahassee tomorrow?', ''), 'Tallahassee');
  assert.equal(extractWeatherLocation('Tallahassee weather December 28, 2026', ''), 'Tallahassee');
  assert.equal(extractWeatherLocation('Will it rain on the 28th?', 'Tallahassee'), 'Tallahassee');
  assert.equal(extractWeatherLocation('What is the forecast for biking tomorrow?', 'Tallahassee'), 'Tallahassee');
  assert.equal(extractWeatherLocation('Tell me a joke', 'Tallahassee'), null);
});

await test('MemoryStore supports Graphiti temporal invalidation (validAt/invalidAt/supersededBy) and SQLite FTS5 archival search', () => {
  const memDir = path.join(tmpDir, 'mem-test');
  const store = new MemoryStore(memDir);

  const added = store.reconcileFact({
    action: 'ADD',
    title: 'Spotify Control Engine',
    category: 'project',
    details: 'Uses Spotify Web API MCP with client secret.',
    tier: 'core',
  });
  assert.equal(added.applied, true);
  assert.equal(added.action, 'ADD');

  // Graphiti temporal UPDATE supersedes old fact instead of erasing history
  const updated = store.reconcileFact({
    action: 'UPDATE',
    title: 'Spotify Control Engine',
    targetTitleOrId: 'Spotify Control Engine',
    category: 'project',
    details: 'Switched to native Windows spotify_cli.exe with zero tokens.',
    tier: 'core',
  });
  assert.equal(updated.applied, true);
  assert.equal(updated.action, 'UPDATE');

  // Default archival search returns ONLY the active fact, NOT the superseded one
  const activeHits = store.searchArchival('Spotify');
  assert.equal(activeHits.length, 1);
  assert.ok(activeHits[0].details.includes('spotify_cli.exe'));

  // Historical search (`includeSuperseded: true`) preserves full Graphiti timeline
  const allHits = store.searchArchival('Spotify', { includeSuperseded: true });
  assert.equal(allHits.length, 2);
  const old = allHits.find((x) => x.invalidAt);
  assert.ok(old, 'Expected superseded entry with invalidAt timestamp');
  assert.equal(old.supersededBy, updated.entry.id);

  // Archival-tier note stays searchable via searchArchival without bloating Core prompt
  store.reconcileFact({
    action: 'ADD',
    title: 'Kayak Launch Spot',
    category: 'note',
    details: 'Wakulla River spring launch is great when wind is under 12 mph.',
    tier: 'archival',
  });
  const corePrompt = store.buildCompactInjection(2000);
  assert.ok(!corePrompt.includes('Wakulla River'), 'Archival note should not bloat Core prompt');
  const kayakHits = store.searchArchival('Wakulla kayak');
  assert.equal(kayakHits.length, 1);
  assert.equal(kayakHits[0].title, 'Kayak Launch Spot');
});

await test('parseReconcileOpsJson cleanly extracts ADD/UPDATE/DELETE/NOOP ops', () => {
  const ops = parseReconcileOpsJson(
    '```json\n{"ops":[{"action":"ADD","title":"Bike Setup","category":"preference","details":"Prefers dry trails over 55F","tier":"archival"},{"action":"NOOP","title":"Ignore","details":""}]}\n```'
  );
  assert.equal(ops.length, 2);
  assert.equal(ops[0].action, 'ADD');
  assert.equal(ops[0].tier, 'archival');
});

await test('assessMissionScope auto-escalates heavy builds/research without needing the keyword Antigravity', () => {
  const heavyBuild = intentClassifier.assessMissionScope(
    'Build me a web dashboard app that tracks my bike rides and run the tests to verify it works'
  );
  assert.equal(heavyBuild.shouldEscalateToAntigravity, true);
  assert.ok(heavyBuild.suggestedWorkers.length >= 2);

  const quickButler = intentClassifier.assessMissionScope('What is the weather tomorrow in Tallahassee?');
  assert.equal(quickButler.shouldEscalateToAntigravity, false);

  const playMusic = intentClassifier.assessMissionScope('Play Ott on Spotify');
  assert.equal(playMusic.shouldEscalateToAntigravity, false);
});

await test('MCP App Hub includes Vercel Agent Desktop & Agent Browser presets and SettingsStore persists autoEscalateAntigravity', () => {
  const ids = new Set(MCP_APP_PRESETS.map((p) => p.id));
  assert.ok(ids.has('agent-desktop'), 'Missing agent-desktop preset');
  assert.ok(ids.has('agent-browser'), 'Missing agent-browser preset');

  const store = new SettingsStore();
  store.update({ autoEscalateAntigravity: 'auto' });
  const reloaded = new SettingsStore();
  assert.equal(reloaded.getRaw().autoEscalateAntigravity, 'auto');
});

await test('sanitizeGeminiMcpSchema always provides items for ARRAY properties (fixes PhotoCraft command_batch 1007)', () => {
  const schema = sanitizeGeminiMcpSchema({
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        description: 'Batch commands to run',
        items: { type: 'object', properties: { id: { type: 'string' }, params: { type: 'object' } } },
      },
      bareList: { type: 'array' },
      nullableLabel: { type: ['string', 'null'] },
    },
    required: ['steps'],
  });
  assert.equal(schema.type, 'OBJECT');
  assert.equal(schema.properties.steps.type, 'ARRAY');
  assert.equal(schema.properties.steps.items.type, 'OBJECT');
  assert.equal(schema.properties.bareList.type, 'ARRAY');
  assert.equal(schema.properties.bareList.items.type, 'STRING');
  assert.equal(schema.properties.nullableLabel.type, 'STRING');
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
fs.rmSync(tmpDir, { recursive: true, force: true });
if (failed.length > 0) process.exit(1);
