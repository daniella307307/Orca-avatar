#!/usr/bin/env node
// Idle RAM of the real shell: PSS summed over the Electron process tree, the same method as the spike's
// `ram` task (docs/adr/0001-desktop-shell.md section 8). Needs `npm run desktop:build` first.
//   node desktop/tools/ram.mjs --scenario=tray|world|closed [--app=/path/to/packaged/orca]
// `tray` = --hidden, no window ever. `world` = the world open on /muse?quality=high, 1280x800.
// `closed` = the world opened, then closed (the app stays alive in the tray).
// Playwright drives the app, which adds a little to the browser process; treat numbers as +/- a few MiB.
import { _electron as electron } from '@playwright/test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const scenario = arg('scenario', 'world');
const packaged = arg('app', undefined);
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
  let total = 0;
  for (const pid of pids) {
    let type = 'browser';
    try { type = readFileSync(`/proc/${pid}/cmdline`, 'utf8').match(/--type=([\w-]+)/)?.[1] ?? 'browser'; } catch { /* exited */ }
    const mib = pssKb(pid) / 1024;
    byType[type] = +((byType[type] ?? 0) + mib).toFixed(1);
    total += mib;
  }
  return { totalMiB: +total.toFixed(1), processes: pids.length, byType };
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const temp = mkdtempSync(path.join(os.tmpdir(), 'orca-ram-'));
const args = [...(packaged ? [] : [root]), '--no-sandbox', '--ozone-platform=x11', `--user-data-dir=${path.join(temp, 'ud')}`, ...(scenario === 'tray' ? ['--hidden'] : [])];
const app = await electron.launch({
  executablePath: packaged, args, cwd: root,
  env: { ...process.env, XDG_CONFIG_HOME: path.join(temp, 'config') },
});
try {
  const pid = app.process().pid;
  if (scenario !== 'tray') {
    const page = await app.firstWindow();
    await page.goto('app://orca/muse?quality=high', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.documentElement.dataset.wardrobeItems, null, { timeout: 60_000 });
    await sleep(10_000); // shader compile and texture upload settle
    if (scenario === 'closed') {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()));
      await sleep(8000);
    }
  } else {
    await sleep(10_000);
  }
  await sleep(4000);
  const samples = [];
  for (let i = 0; i < 4; i++) { samples.push(treePss(pid)); await sleep(5000); }
  const totals = samples.map((s) => s.totalMiB);
  console.log(JSON.stringify({ scenario, medianMiB: median(totals), samplesMiB: totals, processes: samples.at(-1).processes, byTypeMiB: samples.at(-1).byType }));
} finally {
  await app.close().catch(() => undefined);
  rmSync(temp, { recursive: true, force: true });
}
