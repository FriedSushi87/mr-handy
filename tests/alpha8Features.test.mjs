/**
 * Mr. Handy v0.9.0-alpha.8 — MCP App Hub, Creative Suite Presets, Smart Tool Routing & Secrets Suite
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mrhandy-alpha8-'));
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
const { MCP_APP_PRESETS, McpHubManager } = require('../dist/electron/services/mcpHub.js');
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

console.log('\nMr. Handy v0.9.0-alpha.8 — MCP App Hub, Presets & Encryption Suite\n');

await test('MCP App Presets include Spotify, ArtCraft suite, Blender, Figma, Canva, GIMP & Home Assistant with setup steps', () => {
  const ids = new Set(MCP_APP_PRESETS.map((p) => p.id));
  for (const reqId of [
    'spotify',
    'artcraft-photocraft',
    'artcraft-vectorcraft',
    'artcraft-studio',
    'blender',
    'figma',
    'canva',
    'gimp',
    'ffmpeg',
    'home-assistant',
  ]) {
    assert.ok(ids.has(reqId), `Missing expected MCP preset: ${reqId}`);
  }
  for (const p of MCP_APP_PRESETS) {
    assert.ok(p.setupSteps && p.setupSteps.length > 25, `Preset ${p.id} missing clear setupSteps`);
  }
});

await test('McpHubManager smart tool router prioritizes prompt-relevant tools when >18 tools exist', () => {
  const hub = new McpHubManager();
  // Inject 30 mock tools across Spotify, PhotoCraft, and Blender directly into toolIndex
  const index = hub['toolIndex'];
  for (let i = 0; i < 12; i++) {
    index.set(`mcp_spot_tool_${i}`, {
      serverId: 'spot',
      serverName: 'Spotify (Web API)',
      presetId: 'spotify',
      name: i === 0 ? 'play_track' : `spotify_op_${i}`,
      qualifiedName: `mcp_spot_tool_${i}`,
      description: '[MCP: Spotify] Control music playback and queue',
      inputSchema: { type: 'object', properties: {} },
    });
  }
  for (let i = 0; i < 12; i++) {
    index.set(`mcp_pc_tool_${i}`, {
      serverId: 'pc',
      serverName: 'ArtCraft PhotoCraft',
      presetId: 'artcraft-photocraft',
      name: i === 0 ? 'add_blur_filter' : `layer_op_${i}`,
      qualifiedName: `mcp_pc_tool_${i}`,
      description: '[MCP: PhotoCraft] Edit raster image layers and filters',
      inputSchema: { type: 'object', properties: {} },
    });
  }
  for (let i = 0; i < 10; i++) {
    index.set(`mcp_bl_tool_${i}`, {
      serverId: 'bl',
      serverName: 'Blender 3D',
      presetId: 'blender',
      name: `blender_mesh_${i}`,
      qualifiedName: `mcp_bl_tool_${i}`,
      description: '[MCP: Blender] Create 3D meshes and studio lighting',
      inputSchema: { type: 'object', properties: {} },
    });
  }

  const pickedPhoto = hub.selectToolsForPrompt('Add a blur filter to the layer in PhotoCraft', 10);
  assert.equal(pickedPhoto.length, 10);
  assert.ok(
    pickedPhoto.slice(0, 5).every((t) => t.serverId === 'pc'),
    'Expected top PhotoCraft tools to be prioritized for PhotoCraft prompt'
  );

  const pickedSpot = hub.selectToolsForPrompt('Play Ott on Spotify and queue next song', 10);
  assert.ok(
    pickedSpot.slice(0, 5).every((t) => t.serverId === 'spot'),
    'Expected top Spotify tools to be prioritized for Spotify prompt'
  );
});

await test('SettingsStore encrypts MCP bearerToken & env secrets, masks in getPublic(), and decrypts for runtime', () => {
  const store = new SettingsStore();
  const pub = store.update({
    mcpServers: [
      {
        id: 'mcp-spotify-1',
        name: 'Spotify (Web API)',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@marcelmarais/spotify-mcp'],
        env: { SPOTIFY_CLIENT_ID: 'cid_secret_123', SPOTIFY_CLIENT_SECRET: 'csec_secret_456' },
        readOnly: false,
        presetId: 'spotify',
        enabled: true,
      },
      {
        id: 'mcp-figma-1',
        name: 'Figma',
        transport: 'http',
        command: '',
        args: [],
        url: 'https://mcp.figma.com/mcp',
        bearerToken: 'figd_super_secret_token',
        readOnly: true,
        presetId: 'figma',
        enabled: true,
      },
    ],
  });

  // Public output must mask secrets
  assert.equal(pub.mcpServers.length, 2);
  assert.equal(pub.mcpServers[0].env.SPOTIFY_CLIENT_ID, '__KEEP_SECRET__');
  assert.equal(pub.mcpServers[1].bearerToken, '__KEEP_SECRET__');
  assert.equal(pub.mcpServers[1].readOnly, true);

  // Runtime decrypted output must restore exact plaintext values
  const dec = store.getDecryptedMcpServers();
  assert.equal(dec[0].env.SPOTIFY_CLIENT_ID, 'cid_secret_123');
  assert.equal(dec[0].env.SPOTIFY_CLIENT_SECRET, 'csec_secret_456');
  assert.equal(dec[1].bearerToken, 'figd_super_secret_token');

  // Re-saving with __KEEP_SECRET__ placeholder preserves existing encrypted secrets!
  store.update({ mcpServers: pub.mcpServers });
  const decAfterResave = store.getDecryptedMcpServers();
  assert.equal(decAfterResave[0].env.SPOTIFY_CLIENT_SECRET, 'csec_secret_456');
  assert.equal(decAfterResave[1].bearerToken, 'figd_super_secret_token');
});

await test('Windows quickActions.ts launches Spotify cleanly without --force-renderer-accessibility crash flag', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'electron', 'services', 'quickActions.ts'), 'utf8');
  assert.ok(!src.includes('--force-renderer-accessibility'), 'Spotify crash flag should not be present');
});

try {
  fs.rmSync(tmpDir, { recursive: true, force: true });
} catch {}

const failed = results.filter((r) => !r.ok);
if (failed.length) {
  console.error(`\n${failed.length} test(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${results.length} alpha.8 tests passed!\n`);
