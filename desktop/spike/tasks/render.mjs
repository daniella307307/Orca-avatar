// Measure 1: the built app inside Electron. Routes render, avatar renders, console errors, GPU string, frame time.
import { app } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { frameProbeSource } from '../frame-probe.mjs';
import { makeWindow, report, sleep, sw, waitForCanvas, waitLoaded } from '../lib.mjs';

/** Fraction of pixels that differ clearly from the top-left pixel. ~0 means a blank/flat frame. */
const nonFlat = (img) => {
  const b = img.toBitmap();
  const [b0, g0, r0] = [b[0], b[1], b[2]];
  let diff = 0;
  const n = b.length / 4;
  for (let i = 0; i < b.length; i += 4) if (Math.abs(b[i] - b0) + Math.abs(b[i + 1] - g0) + Math.abs(b[i + 2] - r0) > 40) diff++;
  return +(diff / n).toFixed(3);
};

export async function run() {
  const out = sw('out');
  if (out) mkdirSync(out, { recursive: true });
  const quality = sw('quality', 'high');
  const seconds = Number(sw('seconds', 6));

  for (const route of ['/', `/muse?quality=${quality}`, '/diary']) {
    const win = makeWindow({ route, width: 1280, height: 800 });
    await waitLoaded(win);
    const canvasAfterMs = await waitForCanvas(win);
    await sleep(route.startsWith('/muse') ? 9000 : 4000); // VRM fetch/parse, shader compile
    const image = await win.webContents.capturePage();
    const title = win.getTitle();
    const heading = await win.webContents.executeJavaScript('document.querySelector("h1,h2")?.textContent ?? null');
    const pathname = await win.webContents.executeJavaScript('location.href');
    if (out) writeFileSync(path.join(out, `route${route.replace(/[^\w]/g, '_')}.png`), image.toPNG());
    report('route', { route, href: pathname, title, heading, canvasAfterMs, nonFlatFraction: nonFlat(image),
      consoleErrors: win.messages.filter((m) => m.level === 'error' || m.level === 3).length, consoleSample: win.messages.slice(0, 5) });
    if (route.startsWith('/muse')) {
      const frame = await win.webContents.executeJavaScript(`${frameProbeSource}(${seconds * 1000})`);
      report('frame-time', { route, ...frame });
      const ls = await win.webContents.executeJavaScript('localStorage.setItem("spike","1"), localStorage.getItem("spike")');
      report('localStorage-on-app-scheme', { works: ls === '1' });
      const gpu = await app.getGPUInfo('complete').catch((e) => ({ error: String(e) }));
      report('gpu', {
        devices: (gpu.gpuDevice ?? []).map((d) => ({ vendorId: d.vendorId, deviceId: d.deviceId, active: d.active })),
        glRenderer: gpu.auxAttributes?.glRenderer, glImplementation: gpu.auxAttributes?.glImplementationParts,
        featureStatus: app.getGPUFeatureStatus(),
      });
    }
    win.destroy();
  }
}
