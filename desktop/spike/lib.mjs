// Shared helpers for the desktop spike (ADR 0001). Plain ESM, no build step.
import { app, BrowserWindow, protocol } from 'electron';
import { execFile } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '../..');
export const dist = path.join(root, 'dist');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sw = (name, fallback) => (app.commandLine.hasSwitch(name) ? app.commandLine.getSwitchValue(name) || true : fallback);

/** One machine-readable line per result, so the ADR numbers can be regenerated. */
export const report = (key, value) => console.log(`SPIKE_RESULT ${JSON.stringify({ key, ...(typeof value === 'object' && value ? value : { value }) })}`);

/** Run a CLI tool and return trimmed stdout (or the error text). Never throws. */
export const sh = (cmd, argv, timeout = 8000) =>
  new Promise((resolve) => execFile(cmd, argv, { timeout }, (err, out, errOut) => resolve((err ? `ERR ${err.code ?? ''} ${errOut || err.message}` : out).trim())));

// ---- app:// protocol -------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.vrm': 'model/gltf-binary', '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

/** Must run before `ready`. `standard` + `secure` give localStorage, fetch and service-worker-grade origin rules. */
export function registerAppScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  ]);
}

/** Serves dist/ at app://orca/ with explicit MIME types and SPA fallback to index.html for extensionless paths. */
export function handleAppScheme() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    let file = path.join(dist, path.normalize(rel));
    if (!file.startsWith(dist)) return new Response('forbidden', { status: 403 });
    try {
      const s = await stat(file);
      if (s.isDirectory()) file = path.join(file, 'index.html');
    } catch {
      if (path.extname(rel)) return new Response('not found', { status: 404 });
      file = path.join(dist, 'index.html'); // SPA fallback: /muse, /diary, ...
    }
    const body = await readFile(file);
    return new Response(body, { headers: { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' } });
  });
}

// ---- windows ---------------------------------------------------------------------------------

export function makeWindow({ route = '/', width = 1280, height = 800, show = true, ...rest } = {}) {
  const win = new BrowserWindow({
    width, height, show,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    ...rest,
  });
  const messages = [];
  win.webContents.on('console-message', (...a) => {
    const d = a[0]?.message !== undefined ? a[0] : { level: a[1], message: a[2] };
    messages.push({ level: d.level, message: String(d.message).slice(0, 300) });
  });
  win.messages = messages;
  if (route) win.loadURL(`app://orca${route}`);
  return win;
}

export const waitLoaded = (win) =>
  win.webContents.isLoading() ? new Promise((r) => win.webContents.once('did-finish-load', r)) : Promise.resolve();

export async function waitForCanvas(win, timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await win.webContents.executeJavaScript('!!document.querySelector("canvas")')) return Date.now() - t0;
    await sleep(250);
  }
  return null;
}

// ---- memory ----------------------------------------------------------------------------------

const readKb = (pid, field) => {
  try {
    const m = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(new RegExp(`^${field}:\\s+(\\d+) kB`, 'm'));
    return m ? Number(m[1]) : 0;
  } catch { return 0; }
};

/** PSS in MiB, summed over this process and every descendant (zygote, GPU, renderers, utility). */
export function treePss() {
  const parent = new Map();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      parent.set(Number(d), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]));
    } catch { /* exited */ }
  }
  const pids = [process.pid];
  for (let i = 0; i < pids.length; i++) for (const [pid, ppid] of parent) if (ppid === pids[i]) pids.push(pid);
  const rows = pids.map((pid) => {
    let type = 'browser';
    // Chromium rewrites argv of forked children, so the args may be space-joined inside one NUL chunk.
    try { type = readFileSync(`/proc/${pid}/cmdline`, 'utf8').match(/--type=([\w-]+)/)?.[1] ?? 'browser'; } catch { /* exited */ }
    return { pid, type, pssMiB: readKb(pid, 'Pss') / 1024 };
  });
  const byType = {};
  for (const r of rows) byType[r.type] = +((byType[r.type] ?? 0) + r.pssMiB).toFixed(1);
  return { rows: rows.map((r) => [r.pid, r.type, +r.pssMiB.toFixed(1)]), totalMiB: +rows.reduce((a, r) => a + r.pssMiB, 0).toFixed(1), processes: rows.length, byType };
}

export async function listDir(p) { return readdir(p); }
