// Measure 2C: single-instance lock + `second-instance` toggle (what `orca --toggle` bound to a GNOME shortcut would do).
import { app } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { here, makeWindow, report, sleep, sw } from '../lib.mjs';
import { BrowserWindow } from 'electron';

export async function run() {
  if (!app.requestSingleInstanceLock()) {
    // Second process: the lock holder gets our argv; we just leave.
    return;
  }
  const win = new BrowserWindow({ width: 240, height: 320, frame: false, transparent: true, show: true });
  await win.loadFile(path.join(here, 'window-test.html'));
  const toggles = [];
  app.on('second-instance', (_e, argv) => {
    const sent = Number(argv.find((a) => a.startsWith('--t='))?.slice(4));
    const before = win.isVisible();
    win.isVisible() ? win.hide() : win.show();
    toggles.push({ latencyMs: Date.now() - sent, visibleBefore: before, visibleAfter: win.isVisible() });
  });
  await sleep(1000);
  const rounds = Number(sw('rounds', 5));
  for (let i = 0; i < rounds; i++) {
    const t = Date.now();
    const child = spawn(process.execPath, [...process.argv.slice(1).filter((a) => !a.startsWith('--t=')), '--toggle', `--t=${t}`], { stdio: 'ignore' });
    const exit = await new Promise((r) => child.on('exit', (code) => r({ code, childLifetimeMs: Date.now() - t })));
    await sleep(500);
    report('toggle', { round: i + 1, ...toggles[i], ...exit });
  }
  const lat = toggles.map((t) => t.latencyMs).sort((a, b) => a - b);
  report('single-instance-summary', { rounds, secondInstanceEvents: toggles.length, latencyMs: lat, medianMs: lat[Math.floor(lat.length / 2)] });
  win.destroy();
}
