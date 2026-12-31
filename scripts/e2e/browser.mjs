/**
 * Minimal Chrome DevTools Protocol driver for the DSH real-UI e2e smoke test.
 * Zero dependencies: relies on Node's global fetch/WebSocket and a local Chrome/Chromium.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    let timer;
    const done = () => { clearTimeout(timer); resolve(); };
    timer = setTimeout(done, timeoutMs);
    child.once('exit', done);
  });
}

/**
 * Launch headless Chrome/Chromium and attach to its first page target.
 * @param {{ executablePath: string, userDataDir: string, timeoutMs?: number }} options
 */
export async function launchBrowser({ executablePath, userDataDir, timeoutMs = 20000 }) {
  if (typeof WebSocket !== 'function' || typeof fetch !== 'function') {
    throw new Error('Node 22+ with global fetch/WebSocket is required for the e2e browser driver');
  }
  if (!existsSync(executablePath)) throw new Error(`Chrome executable not found: ${executablePath}`);
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,1000',
    'about:blank',
  ];
  const child = spawn(executablePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + String(chunk)).slice(-8000); });

  const portFile = join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(portFile)) {
    if (child.exitCode !== null) throw new Error(`Chrome exited before opening DevTools:\n${stderr}`);
    if (Date.now() > deadline) {
      try { child.kill('SIGKILL'); } catch {}
      throw new Error(`Timed out waiting for Chrome DevTools port (${portFile}). stderr:\n${stderr}`);
    }
    await sleep(100);
  }

  const [port] = readFileSync(portFile, 'utf8').trim().split('\n');
  let targets;
  const targetDeadline = Date.now() + 10000;
  for (;;) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      if (Array.isArray(targets) && targets.some((target) => target.type === 'page')) break;
    } catch (error) {
      if (Date.now() > targetDeadline) throw new Error(`Could not query Chrome DevTools endpoint: ${error.message}`);
    }
    if (Date.now() > targetDeadline) throw new Error('Chrome DevTools exposed no page target');
    await sleep(100);
  }
  const page = targets.find((target) => target.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = (event) => reject(new Error(`WebSocket connection to Chrome failed: ${event.message || 'unknown error'}`));
  });

  let nextId = 0;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(`${message.error.message || 'CDP error'} (${JSON.stringify(message.error)})`));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = (message.params.args || []).map((arg) => arg.value !== undefined ? String(arg.value) : (arg.description ?? '')).join(' ');
      logs.push({ kind: 'console', type: message.params.type, text: text.slice(0, 1000) });
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails || {};
      const text = details.exception && details.exception.description ? details.exception.description : details.text;
      logs.push({ kind: 'exception', type: 'exception', text: String(text || 'unknown exception').slice(0, 1200) });
    } else if (message.method === 'Log.entryAdded') {
      const entry = message.params.entry || {};
      logs.push({ kind: 'log', type: entry.level || 'info', text: `${entry.text || ''}${entry.url ? ` (${entry.url})` : ''}`.slice(0, 1000) });
    }
  };
  ws.onclose = () => {
    for (const { reject } of pending.values()) reject(new Error('Chrome DevTools connection closed'));
    pending.clear();
  };

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) { reject(new Error('Chrome DevTools connection is not open')); return; }
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const message = details.exception && details.exception.description ? details.exception.description : details.text;
      throw new Error(`Page evaluation failed: ${message || 'unknown exception'}`);
    }
    return result.result ? result.result.value : undefined;
  };

  const waitFor = async (expression, { timeoutMs: waitMs = 10000, intervalMs = 150, label = expression } = {}) => {
    const until = Date.now() + waitMs;
    let lastError = null;
    for (;;) {
      try {
        const value = await evaluate(expression);
        if (value) return value;
      } catch (error) {
        lastError = error;
      }
      if (Date.now() > until) {
        const suffix = lastError ? ` Last error: ${lastError.message}` : '';
        throw new Error(`Timed out after ${waitMs}ms waiting for ${label}.${suffix}`);
      }
      await sleep(intervalMs);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  return {
    logs,
    send,
    evaluate,
    waitFor,
    async navigate(url) {
      await send('Page.navigate', { url });
    },
    async pressKey(key, code, virtualKeyCode, { text } = {}) {
      const down = { type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode };
      if (text !== undefined) down.text = text;
      await send('Input.dispatchKeyEvent', down);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode });
    },
    async insertText(text) {
      await send('Input.insertText', { text });
    },
    async screenshot(path) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(path, Buffer.from(shot.data, 'base64'));
    },
    async close() {
      try { if (ws.readyState === WebSocket.OPEN) ws.close(); } catch {}
      if (child.exitCode === null) {
        try { child.kill('SIGTERM'); } catch {}
        await waitForExit(child, 3000);
      }
      if (child.exitCode === null) {
        try { child.kill('SIGKILL'); } catch {}
        await waitForExit(child, 2000);
      }
    },
  };
}
