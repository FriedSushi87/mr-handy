/**
 * Mr. Handy v0.9.0-alpha.9 — Exact Spotify Match, Local Intent Classifier, Balanced Tier,
 * Proactive MCP Setup Offers, Label-Aware Safety Guardrail & Proximity Orb Bar Suite
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-alpha9-'));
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
const {
  pickBestWikidataSpotifyUri,
  pickBestSpotifyCliSearchUri,
  matchSpotifyConnectDevice,
} = require('../dist/electron/services/quickActions.js');
const { intentClassifier } = require('../dist/electron/services/intentClassifier.js');
const { selectExternalModelForPrompt } = require('../dist/electron/services/router.js');
const { isSensitiveUiLabel } = require('../dist/electron/services/uiaEngine.js');
const { SettingsStore } = require('../dist/electron/services/settingsStore.js');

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

console.log('\nMr. Handy v0.9.0-alpha.9 — Spotify, Local Classifier, Balanced Tier & Guardrails Suite\n');

await test('pickBestWikidataSpotifyUri prefers exact artist "Ott" over partial match "Ott Lepland"', () => {
  const searchItems = [
    { id: 'Q370958', label: 'Ott Lepland', description: 'Estonian singer' },
    { id: 'Q7109032', label: 'Ott', description: 'British record producer and psydub musician' },
  ];
  const entities = {
    Q370958: {
      claims: { P1902: [{ mainsnak: { datavalue: { value: 'lepland_wrong_id' } } }] },
    },
    Q7109032: {
      claims: { P1902: [{ mainsnak: { datavalue: { value: '4ptP0tV3C4F8cJMkWzdtXv' } } }] },
    },
  };
  const picked = pickBestWikidataSpotifyUri('ott', searchItems, entities);
  assert.equal(picked?.uri, 'spotify:artist:4ptP0tV3C4F8cJMkWzdtXv');
  assert.equal(picked?.resolvedName, 'Ott');
});

await test('pickBestSpotifyCliSearchUri selects exact Spotify CLI artist or track URIs', () => {
  const ottRes = pickBestSpotifyCliSearchUri('ott', {
    artists: [{ uri: 'spotify:artist:1F102kNzMqsmOpF7AfFmm5', name: 'Ott' }],
    tracks: [{ uri: 'spotify:track:188s885TL0EgDz07BShopC', name: 'The Queen Of All Everything', artists: ['Ott'] }],
    categories_order: ['artists', 'tracks'],
  });
  assert.equal(ottRes?.uri, 'spotify:artist:1F102kNzMqsmOpF7AfFmm5');
  assert.equal(ottRes?.label, 'Ott');

  const trackRes = pickBestSpotifyCliSearchUri('The Queen Of All Everything', {
    artists: [{ uri: 'spotify:artist:1F102kNzMqsmOpF7AfFmm5', name: 'Ott' }],
    tracks: [{ uri: 'spotify:track:188s885TL0EgDz07BShopC', name: 'The Queen Of All Everything', artists: ['Ott'] }],
    categories_order: ['artists', 'tracks'],
  });
  assert.equal(trackRes?.uri, 'spotify:track:188s885TL0EgDz07BShopC');
  assert.equal(trackRes?.kind, 'track');

  const devs = [
    { device_id: 'pc1', name: 'COREYVICTUS', device_type: 'computer', is_self: true },
    { device_id: 'spk1', name: 'Kitchen Alexa', device_type: 'speaker' },
    { device_id: 'ph1', name: 'OnePlus 13', device_type: 'smartphone' },
  ];
  assert.equal(matchSpotifyConnectDevice('smartphone', devs)?.device_id, 'ph1');
  assert.equal(matchSpotifyConnectDevice('Kitchen Alexa', devs)?.device_id, 'spk1');
  assert.equal(matchSpotifyConnectDevice('smartphone', devs.slice(0, 2)), null);
});

await test('quickActions.ts excludes Spotify bottom mini-player bar safely on high-DPI Windows screens', () => {
  const src = fs.readFileSync(path.resolve('electron/services/quickActions.ts'), 'utf8');
  assert.ok(src.includes('- 175'), 'Expected strict -175px bottom mini-player exclusion');
  assert.ok(src.includes('0.72'), 'Expected upper 72% vertical exclusion guard');
});

await test('Local Intent Classifier routes stats/charts to Balanced (Hydrogen) and reserves Deep (Carbon) for explicit deep tasks', () => {
  const stats = intentClassifier.classify('Show me NBA stats and a chart comparing top scorers');
  assert.equal(stats.intent, 'balanced');

  const deep = intentClassifier.classify('Think deeper and perform a formal security review of this architecture');
  assert.equal(deep.intent, 'deep');

  const casual = intentClassifier.classify('Hey Mr. Handy, tell me a quick joke');
  assert.equal(casual.intent, 'fast');

  const vision = intentClassifier.classify('Look at my screen and explain what is blinking');
  assert.equal(vision.intent, 'vision');

  const img = intentClassifier.classify('Generate an image of a cyberpunk butler robot');
  assert.equal(img.intent, 'image');
});

await test('Local Intent Classifier self-tunes when user clicks Retry Smarter / Answer Now', () => {
  const before = intentClassifier.classify('Check my quarterly portfolio rebalance');
  assert.notEqual(before.intent, 'deep');
  intentClassifier.recordCorrection('Check my quarterly portfolio rebalance', 'deep');
  intentClassifier.recordCorrection('Check my quarterly portfolio rebalance', 'deep');
  intentClassifier.recordCorrection('Check my quarterly portfolio rebalance', 'deep');
  const after = intentClassifier.classify('Check my quarterly portfolio rebalance');
  assert.equal(after.intent, 'deep');
});

await test('detectUnconnectedMcpApp proactively spots unconnected apps and stays quiet when connected', () => {
  const offer = intentClassifier.detectUnconnectedMcpApp('Add a Gaussian blur layer in PhotoCraft', new Set());
  assert.ok(offer, 'Expected proactive MCP setup offer for PhotoCraft');
  assert.equal(offer.id, 'artcraft-photocraft');

  const suppressed = intentClassifier.detectUnconnectedMcpApp(
    'Add a Gaussian blur layer in PhotoCraft',
    new Set(['artcraft-photocraft'])
  );
  assert.equal(suppressed, null, 'Should not offer setup when PhotoCraft MCP is already connected');
});

await test('selectExternalModelForPrompt routes across all 7 roles including Balanced', () => {
  const base = {
    autoRoute: true,
    intelligencePreset: 'auto',
    fastModel: 'google/gemini-3.5-flash-lite',
    balancedModel: 'google/gemini-4-hydrogen',
    smartModel: 'anthropic/claude-opus-4',
    desktopModel: 'openai/gpt-5',
    visionModel: 'google/gemini-3.8-flash',
    searchModel: 'perplexity/sonar',
    imageModel: 'openai/gpt-image-1',
  };

  const bal = selectExternalModelForPrompt({ ...base, prompt: 'Make a comparison table and chart of GPU stats' });
  assert.equal(bal.tier, 'Balanced');
  assert.equal(bal.model, 'google/gemini-4-hydrogen');

  const deep = selectExternalModelForPrompt({ ...base, prompt: 'Think deeper and prove this mathematical theorem' });
  assert.equal(deep.tier, 'Smart');
  assert.equal(deep.model, 'anthropic/claude-opus-4');

  const desk = selectExternalModelForPrompt({ ...base, prompt: 'Click the render button in Blender' });
  assert.equal(desk.tier, 'Desktop');
  assert.equal(desk.model, 'openai/gpt-5');

  const fastPreset = selectExternalModelForPrompt({
    ...base,
    prompt: 'Give me an outline of this topic',
    intelligencePreset: 'fast',
  });
  assert.equal(fastPreset.tier, 'Fast');
});

await test('isSensitiveUiLabel blocks destructive/financial buttons while allowing harmless UI controls', () => {
  assert.ok(isSensitiveUiLabel('Delete Account'));
  assert.ok(isSensitiveUiLabel('Place Order'));
  assert.ok(isSensitiveUiLabel('Buy Now'));
  assert.ok(isSensitiveUiLabel('Send Message'));
  assert.ok(isSensitiveUiLabel('Checkout'));
  assert.ok(isSensitiveUiLabel('Uninstall'));

  assert.equal(isSensitiveUiLabel('Play'), false);
  assert.equal(isSensitiveUiLabel('Settings'), false);
  assert.equal(isSensitiveUiLabel('Next Track'), false);
  assert.equal(isSensitiveUiLabel('Search'), false);
});

await test('SettingsStore persists deepThinkerModel="gemini-4-hydrogen" and intelligencePreset cleanly', () => {
  const store = new SettingsStore();
  store.update({ deepThinkerModel: 'gemini-4-hydrogen', intelligencePreset: 'fast' });
  const reloaded = new SettingsStore();
  assert.equal(reloaded.getRaw().deepThinkerModel, 'gemini-4-hydrogen');
  assert.equal(reloaded.getRaw().intelligencePreset, 'fast');
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
fs.rmSync(tmpDir, { recursive: true, force: true });
if (failed.length > 0) process.exit(1);
