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

// Allowlist of verified scanned application paths that `launchLocalExecutable` is permitted to spawn
const verifiedLaunchablePaths = new Set<string>();

function firstExisting(paths: string[]): string | null {
  for (const p of paths) {
    try {
      if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {
      // ignore access errors
    }
  }
  return null;
}

async function whereExe(cmd: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(process.platform === 'win32' ? 'where.exe' : 'which', [cmd], {
      timeout: 2500,
      windowsHide: true,
    });
    const first = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

/**
 * Parallel environment probe (~1.5-2.5s instead of 10.5s serial probing).
 * Detects LM Studio, Ollama, Handy, `agy` CLI, and `windows-mcp.exe` (both mcp_config & ~/.local/bin).
 */
export async function scanEnvironment(
  lmStudioBaseUrl = 'http://127.0.0.1:1234/v1',
  ollamaBaseUrl = 'http://127.0.0.1:11434'
): Promise<ScanResult> {
  const localAppData = process.env.LOCALAPPDATA || '';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const homeDir = os.homedir();

  const lmStudioPath = firstExisting([
    path.join(localAppData, 'Programs', 'LM Studio', 'LM Studio.exe'),
    path.join(localAppData, 'LM-Studio', 'LM Studio.exe'),
    path.join(programFiles, 'LM Studio', 'LM Studio.exe'),
  ]);
  if (lmStudioPath) verifiedLaunchablePaths.add(path.resolve(lmStudioPath).toLowerCase());

  const cleanLmUrl = lmStudioBaseUrl.replace(/\/+$/, '');
  const cleanOllamaUrl = ollamaBaseUrl.replace(/\/+$/, '');

  const [lmProbe, ollamaProbe, handyWhere, agyPath, wmcpWhere] = await Promise.all([
    (async () => {
      try {
        const res = await fetch(`${cleanLmUrl}/models`, { signal: AbortSignal.timeout(2200) });
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ id?: string }> };
          return {
            running: true,
            models: (json.data || []).map((m) => String(m.id || '')).filter(Boolean),
          };
        }
      } catch {
        // not running
      }
      return { running: false, models: [] as string[] };
    })(),
    (async () => {
      try {
        const res = await fetch(`${cleanOllamaUrl}/api/tags`, { signal: AbortSignal.timeout(1800) });
        if (res.ok) {
          const json = (await res.json()) as { models?: Array<{ name?: string }> };
          return {
            running: true,
            models: (json.models || []).map((m) => String(m.name || '')).filter(Boolean),
          };
        }
      } catch {
        // not running
      }
      return { running: false, models: [] as string[] };
    })(),
    whereExe('handy'),
    whereExe('agy'),
    whereExe('windows-mcp'),
  ]);

  const hasQwen4 = lmProbe.models.some((m) => /qwen[-_]?4/i.test(m));

  const handyPath =
    firstExisting([
      path.join(localAppData, 'Handy', 'Handy.exe'),
      path.join(localAppData, 'Programs', 'Handy', 'Handy.exe'),
      path.join(programFiles, 'Handy', 'Handy.exe'),
    ]) || handyWhere;
  if (handyPath) verifiedLaunchablePaths.add(path.resolve(handyPath).toLowerCase());

  const mcpConfigPath = path.join(homeDir, '.gemini', 'config', 'mcp_config.json');
  const defaultWmcpExe = path.join(homeDir, '.local', 'bin', 'windows-mcp.exe');
  let mcpConfigured = false;
  let hasWindowsDesktopMcp = Boolean(fs.existsSync(defaultWmcpExe) || wmcpWhere);
  let hasLmStudioMcp = false;
  try {
    if (fs.existsSync(mcpConfigPath)) {
      const parsed = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
      const servers = parsed?.mcpServers || {};
      mcpConfigured = Object.keys(servers).length > 0;
      if (servers['windows-desktop']) hasWindowsDesktopMcp = true;
      hasLmStudioMcp = Boolean(servers['lmstudio-qwen']);
    }
  } catch {
    // ignore
  }

  return {
    lmStudio: {
      installed: Boolean(lmStudioPath) || lmProbe.running,
      installPath: lmStudioPath,
      serverRunning: lmProbe.running,
      baseUrl: cleanLmUrl,
      models: lmProbe.models,
      hasQwen4,
    },
    ollama: {
      serverRunning: ollamaProbe.running,
      models: ollamaProbe.models,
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

/**
 * Restricted launcher: only spawns verified executables discovered by `scanEnvironment()`
 * (prevents arbitrary command execution if renderer IPC is ever misused).
 */
export function launchLocalExecutable(exePath: string): boolean {
  if (!exePath) return false;
  const resolved = path.resolve(exePath);
  if (!verifiedLaunchablePaths.has(resolved.toLowerCase())) return false;
  try {
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return false;
    const child = spawn(resolved, [], {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {
      // prevent unhandled EventEmitter error crash
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export async function startLmStudioServer(): Promise<{ ok: boolean; output: string }> {
  const lmsPath = path.join(os.homedir(), '.lmstudio', 'bin', 'lms.exe');
  if (!fs.existsSync(lmsPath)) {
    return {
      ok: false,
      output: 'LM Studio CLI (lms.exe) not found. Open LM Studio -> Developer tab -> Start Server.',
    };
  }
  try {
    const { stdout, stderr } = await execFileAsync(lmsPath, ['server', 'start'], {
      timeout: 15000,
      windowsHide: true,
    });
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
    const appendCap = (d: Buffer) => {
      if (output.length < 8000) output += d.toString();
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      resolve({ ok: false, output: 'winget timed out after 3 minutes.' });
    }, 180_000);

    child.stdout?.on('data', appendCap);
    child.stderr?.on('data', appendCap);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, output: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const clean = output.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trim();
      const alreadyInstalled = code === -1978335189 || /already installed|no available upgrade/i.test(clean);
      resolve({
        ok: code === 0 || alreadyInstalled,
        output: clean || (code === 0 ? 'Handy installed!' : `winget exited with code ${code}`),
      });
    });
  });
}

export async function installWindowsMcp(): Promise<{ ok: boolean; output: string }> {
  const uvExe = path.join(os.homedir(), '.local', 'bin', 'uv.exe');
  const uvCmd = fs.existsSync(uvExe) ? uvExe : 'uv';
  let uvErrMsg = '';
  try {
    const { stdout, stderr } = await execFileAsync(uvCmd, ['tool', 'install', 'windows-mcp'], {
      timeout: 120000,
      windowsHide: true,
    });
    return {
      ok: true,
      output: (stdout || stderr || 'windows-mcp installed! Click Rescan PC.').trim().slice(0, 300),
    };
  } catch (err) {
    uvErrMsg = String((err as Error)?.message || err).slice(0, 120);
  }

  try {
    const { stdout, stderr } = await execFileAsync('pip', ['install', 'windows-mcp'], {
      timeout: 120000,
      windowsHide: true,
    });
    return {
      ok: true,
      output: (stdout || stderr || 'windows-mcp installed via pip!').trim().slice(0, 300),
    };
  } catch (err) {
    const pipErr = String((err as Error)?.message || err).slice(0, 120);
    return {
      ok: false,
      output: `Auto-install needs uv or Python pip (uv: ${uvErrMsg} | pip: ${pipErr}). Use the Windows-MCP link to install.`,
    };
  }
}
