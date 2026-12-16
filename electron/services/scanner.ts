import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ScanResult {
  lmStudio: {
    installed: boolean;
    installPath: string | null;
    serverRunning: boolean;
    baseUrl: string;
    models: string[];
    hasQwen4: boolean;
  };
  ollama: {
    serverRunning: boolean;
    models: string[];
  };
  handy: {
    installed: boolean;
    installPath: string | null;
  };
  antigravity: {
    cliInstalled: boolean;
    cliPath: string | null;
    mcpConfigured: boolean;
    hasWindowsDesktopMcp: boolean;
    hasLmStudioMcp: boolean;
  };
}

function firstExisting(paths: string[]): string | null {
  for (const p of paths) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      // ignore access errors
    }
  }
  return null;
}

async function whereExe(cmd: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('where.exe', [cmd], { timeout: 3000 });
    const first = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

export async function scanEnvironment(
  lmStudioBaseUrl = 'http://127.0.0.1:1234/v1',
  ollamaBaseUrl = 'http://127.0.0.1:11434'
): Promise<ScanResult> {
  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const homeDir = os.homedir();

  // 1. LM Studio install + running models
  const lmStudioPath = firstExisting([
    path.join(localAppData, 'Programs', 'LM Studio', 'LM Studio.exe'),
    path.join(localAppData, 'LM-Studio', 'LM Studio.exe'),
    path.join(programFiles, 'LM Studio', 'LM Studio.exe'),
  ]);

  let lmServerRunning = false;
  let lmModels: string[] = [];
  const cleanLmUrl = lmStudioBaseUrl.replace(/\/+$/, '');
  try {
    const res = await fetch(`${cleanLmUrl}/models`, {
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      lmServerRunning = true;
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      lmModels = (json.data || []).map((m) => String(m.id || '')).filter(Boolean);
    }
  } catch {
    // LM Studio local server not started yet
  }

  const hasQwen4 = lmModels.some((m) => m.toLowerCase().includes('qwen4'));

  // 2. Ollama fallback check
  let ollamaRunning = false;
  let ollamaModels: string[] = [];
  try {
    const res = await fetch(`${ollamaBaseUrl.replace(/\/+$/, '')}/api/tags`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      ollamaRunning = true;
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      ollamaModels = (json.models || []).map((m) => String(m.name || '')).filter(Boolean);
    }
  } catch {
    // Ollama not running
  }

  // 3. Handy local dictation detection
  const handyPath =
    firstExisting([
      path.join(localAppData, 'Handy', 'Handy.exe'),
      path.join(localAppData, 'Programs', 'Handy', 'Handy.exe'),
      path.join(programFiles, 'Handy', 'Handy.exe'),
    ]) || (await whereExe('handy'));

  // 4. Antigravity CLI & MCP config detection
  const agyPath = await whereExe('agy');
  const mcpConfigPath = path.join(homeDir, '.gemini', 'config', 'mcp_config.json');
  let mcpConfigured = false;
  let hasWindowsDesktopMcp = false;
  let hasLmStudioMcp = false;
  try {
    if (fs.existsSync(mcpConfigPath)) {
      const parsed = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
      const servers = parsed?.mcpServers || {};
      mcpConfigured = Object.keys(servers).length > 0;
      hasWindowsDesktopMcp = Boolean(servers['windows-desktop']);
      hasLmStudioMcp = Boolean(servers['lmstudio-qwen']);
    }
  } catch {
    // ignore
  }

  return {
    lmStudio: {
      installed: Boolean(lmStudioPath) || lmServerRunning,
      installPath: lmStudioPath,
      serverRunning: lmServerRunning,
      baseUrl: cleanLmUrl,
      models: lmModels,
      hasQwen4,
    },
    ollama: {
      serverRunning: ollamaRunning,
      models: ollamaModels,
    },
    handy: {
      installed: Boolean(handyPath),
      installPath: handyPath,
    },
    antigravity: {
      cliInstalled: Boolean(agyPath),
      cliPath: agyPath,
      mcpConfigured,
      hasWindowsDesktopMcp,
      hasLmStudioMcp,
    },
  };
}

export function launchLocalExecutable(exePath: string): boolean {
  if (!exePath || !fs.existsSync(exePath)) return false;
  const child = spawn(exePath, [], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return true;
}

export async function startLmStudioServer(): Promise<{ ok: boolean; output: string }> {
  const lmsPath = path.join(os.homedir(), '.lmstudio', 'bin', 'lms.exe');
  if (!fs.existsSync(lmsPath)) {
    return { ok: false, output: 'LM Studio CLI (lms.exe) not found. Open LM Studio -> Developer tab -> Start Server.' };
  }
  try {
    const { stdout, stderr } = await execFileAsync(lmsPath, ['server', 'start'], { timeout: 15000 });
    return { ok: true, output: (stdout || stderr || 'LM Studio server started on port 1234.').trim() };
  } catch (err) {
    return { ok: false, output: String((err as Error)?.message || err) };
  }
}

export function installHandyViaWinget(): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      'winget',
      ['install', '-e', '--id', 'cjpais.Handy', '--accept-source-agreements', '--accept-package-agreements'],
      { windowsHide: false }
    );
    let output = '';
    child.stdout?.on('data', (d) => (output += d.toString()));
    child.stderr?.on('data', (d) => (output += d.toString()));
    child.on('error', (err) => resolve({ ok: false, output: err.message }));
    child.on('close', (code) =>
      resolve({
        ok: code === 0,
        output: output.trim() || (code === 0 ? 'Handy installed!' : `winget exited with code ${code}`),
      })
    );
  });
}

export async function installWindowsMcp(): Promise<{ ok: boolean; output: string }> {
  // Try uv tool install windows-mcp first (fast, standalone executable in ~/.local/bin/windows-mcp.exe)
  const uvExe = path.join(os.homedir(), '.local', 'bin', 'uv.exe');
  const uvCmd = fs.existsSync(uvExe) ? uvExe : 'uv';
  try {
    const { stdout, stderr } = await execFileAsync(uvCmd, ['tool', 'install', 'windows-mcp'], {
      timeout: 120000,
    });
    return {
      ok: true,
      output: (stdout || stderr || 'windows-mcp installed! Click Rescan PC.').trim().slice(0, 300),
    };
  } catch {
    // Fallback to pip install windows-mcp
    try {
      const { stdout, stderr } = await execFileAsync('pip', ['install', 'windows-mcp'], {
        timeout: 120000,
      });
      return {
        ok: true,
        output: (stdout || stderr || 'windows-mcp installed via pip!').trim().slice(0, 300),
      };
    } catch (err) {
      return {
        ok: false,
        output: `Auto-install needs uv or Python pip (${String((err as Error)?.message || err).slice(0, 120)}). Use the Windows-MCP link to install.`,
      };
    }
  }
}
