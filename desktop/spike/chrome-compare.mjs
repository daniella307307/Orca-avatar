#!/usr/bin/env node
// Frame-time baseline: the same built dist/ in system Google Chrome, same page-side probe as the Electron render task.
//   node desktop/spike/chrome-compare.mjs [--ozone=x11|wayland] [--uncapped] [--seconds=6]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frameProbeSource } from './frame-probe.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? (process.argv.includes(`--${n}`) ? true : d);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.vrm': 'model/gltf-binary', '.json': 'application/json', '.png': 'image/png' };

const server = http.createServer(async (req, res) => {
  let file = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try { if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html'); } catch { file = path.join(dist, 'index.html'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  res.end(await readFile(file));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const { chromium } = await import(path.join(root, 'node_modules/playwright-core/index.mjs'));
const ozone = arg('ozone', 'x11');
const args = [`--ozone-platform=${ozone}`, ...(arg('uncapped', false) ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [])];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: false, args });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/muse?quality=high`);
  await page.waitForSelector('canvas');
  await new Promise((r) => setTimeout(r, 9000));
  const frame = await page.evaluate(`${frameProbeSource}(${Number(arg('seconds', 6)) * 1000})`);
  console.log('SPIKE_RESULT ' + JSON.stringify({ key: 'chrome-frame-time', browser: browser.version(), ozone, uncapped: !!arg('uncapped', false), ...frame }));
} finally {
  await browser.close();
  server.close();
}
