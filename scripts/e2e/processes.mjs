/** Process/executable helpers for the isolated DSH e2e harness. */
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Hide local one-time login tokens from logs. */
export function redactSecrets(text) {
  return String(text).replace(/token=[^&\s"']+/g, 'token=<redacted>');
}

function isExecutable(file) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch { return false; }
}

function findOnPath(name) {
  if (name.includes('/') || name.includes('\\')) return isExecutable(name) ? name : null;
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

export function resolveDshBin() {
  const wanted = process.env.DSH_BIN || 'dsh';
  const resolved = findOnPath(wanted);
  if (!resolved) {
    throw new Error(`DSH CLI not found (DSH_BIN=${wanted}). Install @deepseek-ai/dsh@0.4.0-rc.2 or set DSH_BIN to an executable dsh.`);
  }
  return resolved;
}

export function resolveChromeBin() {
  const override = process.env.CHROME_PATH;
  if (override) {
    if (!isExecutable(override)) throw new Error(`CHROME_PATH is not executable: ${override}`);
    return override;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ];
  for (const candidate of candidates) {
    if (isExecutable(candidate)) return candidate;
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    const found = findOnPath(name);
    if (found) return found;
  }
  throw new Error('No Chrome/Chromium executable found. Set CHROME_PATH to a local Chrome or Chromium binary.');
}

/** Run a command and capture its combined output. */
export function runCommand(command, args, { env = process.env, cwd, timeoutMs = 120000, label } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) { reject(error); return; }
    let output = '';
    let settled = false;
    const append = (chunk) => { output = (output + String(chunk)).slice(-400000); };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 1000).unref();
      reject(new Error(`${label || command} timed out after ${timeoutMs}ms. Output:\n${redactSecrets(output.slice(-4000))}`));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      if (settled) return; settled = true;
      reject(new Error(`${label || command} failed to start: ${error.message}`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (settled) return; settled = true;
      resolve({ code, signal, output });
    });
  });
}

export async function runDsh(dshBin, args, { env, cwd, timeoutMs = 180000, label } = {}) {
  const result = await runCommand(dshBin, args, { env, cwd, timeoutMs, label: label || `dsh ${args.slice(0, 3).join(' ')}` });
  if (result.code !== 0) {
    throw new Error(`${label || 'dsh'} exited with code ${result.code}${result.signal ? ` (signal ${result.signal})` : ''}:\n${redactSecrets(result.output.slice(-4000))}`);
  }
  return result.output;
}

/** Start a DSH web server and wait for its tokenized URL. */
export async function startDshServer(dshBin, { profileName, env, cwd, timeoutMs = 90000 }) {
  const child = spawn(dshBin, ['--profile', profileName, '--no-open', '--port', '0'], {
    env, cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  });
  let output = '';
  const append = (chunk) => { output = (output + String(chunk)).slice(-200000); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for DSH web URL. Output:\n${redactSecrets(output.slice(-4000))}`));
    }, timeoutMs);
    const check = () => {
      const match = output.match(/dsh web: (https?:\/\/\S+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); return true; }
      return false;
    };
    child.stdout.on('data', () => { if (check()) return; });
    child.stderr.on('data', () => { check(); });
    child.on('exit', (code, signal) => { clearTimeout(timer); reject(new Error(`DSH web exited early (code ${code}, signal ${signal}). Output:\n${redactSecrets(output.slice(-4000))}`)); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
  });
  let stopped = false;
  const signalChild = (signal) => {
    if (child.exitCode !== null || child.pid === undefined) return;
    try {
      if (process.platform === 'win32') child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch {}
  };
  const stop = async () => {
    if (stopped) return; stopped = true;
    if (child.exitCode !== null) return;
    signalChild('SIGTERM');
    for (let i = 0; i < 40 && child.exitCode === null; i++) await sleep(100);
    if (child.exitCode === null) {
      signalChild('SIGKILL');
      for (let i = 0; i < 20 && child.exitCode === null; i++) await sleep(100);
    }
  };
  return { child, url, output: () => output, stop };
}
