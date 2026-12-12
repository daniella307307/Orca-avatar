// Measure 8: idle RAM as PSS summed over the Electron process tree. `--scenario=world|tray|companion|both|bare`.
import { BrowserWindow, Menu, Tray, nativeImage } from 'electron';
import path from 'node:path';
import { here, makeWindow, report, sleep, sw, treePss, waitForCanvas, waitLoaded } from '../lib.mjs';

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

export async function run() {
  const scenario = sw('scenario', 'world');
  const tray = new Tray(nativeImage.createFromPath(path.join(here, 'assets/tray.png')));
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Quit', role: 'quit' }]));
  let win;
  if (scenario === 'world' || scenario === 'tray') {
    win = makeWindow({ route: '/muse?quality=high', width: 1280, height: 800 });
  } else if (scenario === 'companion') {
    win = makeWindow({ route: '/muse?quality=low', width: 240, height: 320, frame: false, transparent: true, hasShadow: false, resizable: false });
  }
  if (scenario === 'both') {
    win = makeWindow({ route: '/muse?quality=high', width: 1280, height: 800 });
    const small = makeWindow({ route: '/muse?quality=low', width: 240, height: 320, frame: false, transparent: true, hasShadow: false, resizable: false });
    await waitLoaded(small);
    await waitForCanvas(small);
  }
  if (win) {
    await waitLoaded(win);
    await waitForCanvas(win);
    await sleep(10000); // VRM load + shader compile settle
  }
  if (scenario === 'tray') {
    win.destroy(); // the shell's "close world window" behaviour: destroy, keep the app and tray alive
    win = undefined;
    await sleep(8000);
  } else {
    await sleep(4000);
  }
  const samples = [];
  for (let i = 0; i < 4; i++) { samples.push(treePss()); await sleep(5000); }
  const totals = samples.map((s) => s.totalMiB);
  report('idle-ram', { scenario, pssMiBSamples: totals, medianMiB: median(totals), processes: samples.at(-1).processes, rows: samples.at(-1).rows, byTypeMiB: samples.at(-1).byType, windows: BrowserWindow.getAllWindows().length });
  tray.destroy();
}
