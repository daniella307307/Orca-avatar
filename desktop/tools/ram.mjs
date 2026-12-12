#!/usr/bin/env node
// Idle RAM of the real shell: PSS summed over the Electron process tree, the same method as the spike's
// `ram` task (docs/adr/0001-desktop-shell.md section 8). Needs `npm run desktop:build` first.
//   node desktop/tools/ram.mjs --scenario=<name> [--samples=4] [--app=/path/to/packaged/orca]
// Scenarios (a tray icon exists in all of them):
//   tray               --hidden with the companion switched off: no window ever.
//   companion          --hidden: the companion alone, on screen.
//   companion-expanded the companion grown into chat (her chat button pressed), on screen.
//   companion-hidden   the companion shown, then hidden with --toggle (her window is kept, not destroyed).
//   world              the world on /muse?quality=high at 1280x800, companion switched off.
//   world+companion    both on screen.
//   closed             the world opened, then closed, companion switched off.
// Windows are really mapped for a few seconds each, as in the spike. Each run uses a throwaway profile and
// throwaway XDG config and data homes, never the real ones. Playwright drives the app, which adds a little
// to the browser process; treat numbers as +/- a few MiB.
import { _electron as electron } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const scenario = arg('scenario', 'world');
const packaged = arg('app', undefined);
/** The spike and 3b took 4 samples 5 s apart; more show whether memory is still settling. */
const sampleCount = Number(arg('samples', '4'));
const SCENARIOS = ['tray', 'companion', 'companion-expanded', 'companion-hidden', 'world', 'world+companion', 'closed'];
if (!SCENARIOS.includes(scenario)) throw new Error(`unknown scenario ${scenario}; one of ${SCENARIOS.join(', ')}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pssKb = (pid) => {
  try { return Number(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+) kB/m)?.[1] ?? 0); } catch { return 0; }
};
function treePss(rootPid) {
  const parent = new Map();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try { const s = readFileSync(`/proc/${d}/stat`, 'utf8'); parent.set(Number(d), Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[1])); } catch { /* exited */ }
  }
  const pids = [rootPid];
  for (let i = 0; i < pids.length; i++) for (const [pid, ppid] of parent) if (ppid === pids[i]) pids.push(pid);
  const byType = {};
  const renderers = [];
  let total = 0;
  for (const pid of pids) {
    let type = 'browser';
    try { type = readFileSync(`/proc/${pid}/cmdline`, 'utf8').match(/--type=([\w-]+)/)?.[1] ?? 'browser'; } catch { /* exited */ }
    const mib = pssKb(pid) / 1024;
    byType[type] = +((byType[type] ?? 0) + mib).toFixed(1);
    if (type === 'renderer') renderers.push(+mib.toFixed(1));
    total += mib;
  }
  return { totalMiB: +total.toFixed(1), processes: pids.length, byType, renderersMiB: renderers.sort((a, b) => b - a) };
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const temp = mkdtempSync(path.join(os.tmpdir(), 'orca-ram-'));
const env = { ...process.env, XDG_CONFIG_HOME: path.join(temp, 'config'), XDG_DATA_HOME: path.join(temp, 'data') };
delete env.ORCA_E2E_HIDE_WINDOWS;
// Nothing here can reach Anthropic: no credentials from this shell, and chat (if opened) answers from a script.
for (const name of Object.keys(env)) if (name.startsWith('ANTHROPIC_')) delete env[name];
env.ORCA_E2E_ASSISTANT = 'scripted';
// --password-store=basic: the person's real keyring is never opened.
const baseArgs = [...(packaged ? [] : [root]), '--no-sandbox', '--ozone-platform=x11', '--password-store=basic', `--user-data-dir=${path.join(temp, 'ud')}`];
const launch = (extra, hideWindows = false) =>
  electron.launch({ executablePath: packaged, args: [...baseArgs, ...extra], cwd: root, env: hideWindows ? { ...env, ORCA_E2E_HIDE_WINDOWS: '1' } : env });

/** A second `orca` process: it hands its argv to the running one and exits. */
const secondInstance = (...extra) =>
  new Promise((resolve, reject) => {
    const child = spawn(packaged ?? path.join(root, 'node_modules/electron/dist/electron'), [...baseArgs, ...extra], { env, stdio: 'ignore' });
    const timer = setTimeout(() => (child.kill('SIGTERM'), reject(new Error('second instance did not exit'))), 30_000);
    child.on('exit', () => (clearTimeout(timer), resolve()));
  });

const COMPANION = 'ORCA companion';
const companionShown = (app) => app.evaluate(({ BrowserWindow }, title) => BrowserWindow.getAllWindows().some((w) => w.getTitle() === title && w.isVisible()), COMPANION);
async function pageOf(app, companion) {
  const match = (p) => p.url().startsWith('app://orca/') && p.url().includes('companion.html') === companion;
  await until(() => app.windows().some(match), `the ${companion ? 'companion' : 'world'} window`);
  return app.windows().find(match);
}
const rendered = (page) => page.waitForFunction(() => !!document.documentElement.dataset.wardrobeItems, null, { timeout: 60_000 });

async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const readKv = (key) => {
  try {
    const db = new DatabaseSync(path.join(env.XDG_DATA_HOME, 'orca', 'orca.db'), { readOnly: true });
    try { return db.prepare('SELECT value FROM kv WHERE key = ?').get(key)?.value; } finally { db.close(); }
  } catch { return undefined; }
};

/** Switches the companion off in this profile the way a person would (--toggle), with nothing mapped on screen. */
async function switchCompanionOff() {
  const app = await launch(['--hidden'], true);
  try {
    await app.firstWindow();
    await secondInstance('--toggle');
    await until(() => readKv('shell.companion.visible') === 'false', 'the companion to be switched off');
  } finally {
    await app.close().catch(() => undefined);
  }
}

try {
  const companionOn = scenario.startsWith('companion') || scenario === 'world+companion';
  if (!companionOn) await switchCompanionOff();
  const worldOn = scenario.startsWith('world') || scenario === 'closed';
  const app = await launch(worldOn ? [] : ['--hidden']);
  try {
    const pid = app.process().pid;
    if (worldOn) {
      const world = await pageOf(app, false);
      await world.goto('app://orca/muse?quality=high', { waitUntil: 'domcontentloaded' });
      await rendered(world);
    }
    if (companionOn) {
      const companion = await pageOf(app, true);
      await rendered(companion);
      if (scenario === 'companion-expanded') {
        await companion.getByRole('button', { name: /^Chat with / }).click();
        await companion.getByRole('list', { name: 'Conversation' }).waitFor();
      }
    }
    await sleep(10_000); // shader compile and texture upload settle
    if (scenario === 'closed') {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()));
      await sleep(8000);
    }
    if (scenario === 'companion-hidden') {
      await secondInstance('--toggle');
      await until(async () => !(await companionShown(app)), 'the companion to hide');
      await sleep(8000);
    }
    await sleep(4000);
    const listWindows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => `${w.getTitle()}${w.isVisible() ? '' : ' (hidden)'}`).join(', '));
    const windows = await listWindows();
    const samples = [];
    for (let i = 0; i < sampleCount; i++) {
      samples.push(treePss(pid));
      // A click on the tray icon opens the world mid-run; those samples measure a different scenario.
      const now = await listWindows();
      if (now !== windows) throw new Error(`windows changed during sampling, from [${windows}] to [${now}]; run again`);
      await sleep(5000);
    }
    const totals = samples.map((s) => s.totalMiB);
    const last = samples.at(-1);
    console.log(JSON.stringify({ scenario, medianMiB: median(totals), samplesMiB: totals, windows, processes: last.processes, byTypeMiB: last.byType, renderersMiB: last.renderersMiB }));
  } finally {
    await app.close().catch(() => undefined);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
