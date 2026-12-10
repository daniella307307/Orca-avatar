// Frame-time probe: node scripts/perf.mjs [--tier=high] [--gpu] [--seconds=5] [--route=/muse] [--runway]
// Starts its own vite server, loads /muse?quality=<tier>, samples requestAnimationFrame
// deltas, and prints mean/p95 frame ms plus the WebGL renderer so you know whether the
// number came from SwiftShader (CPU) or a real GPU.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(root, 'node_modules/playwright-core/index.mjs'));

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.split('=')[1] : true;
};
const tier = arg('tier', 'high');
const gpu = arg('gpu', false);
const seconds = Number(arg('seconds', 5));
const route = arg('route', '/muse');
const port = Number(arg('port', 5201));
const width = Number(arg('width', 1280));
const height = Number(arg('height', 800));

const server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
const url = `http://localhost:${port}`;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(url)).ok) break; } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 500));
}

const args = gpu
  ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-gpu-rasterization', '--disable-frame-rate-limit', '--disable-gpu-vsync']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args });
try {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`${url}${route}?quality=${tier}`);
  await page.locator('canvas').waitFor();
  await page.waitForTimeout(6000); // model load + shader compile
  const result = await page.evaluate(async (ms) => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const info = window.__orcaRenderer?.info;
    const deltas = [];
    let last = performance.now();
    const end = last + ms;
    await new Promise((resolve) => {
      const tick = (t) => {
        deltas.push(t - last);
        last = t;
        t < end ? requestAnimationFrame(tick) : resolve();
      };
      requestAnimationFrame(tick);
    });
    deltas.shift();
    deltas.sort((a, b) => a - b);
    const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    return {
      renderer,
      frames: deltas.length,
      meanMs: +mean.toFixed(1),
      p95Ms: +deltas[Math.floor(deltas.length * 0.95)].toFixed(1),
      fps: +(1000 / mean).toFixed(1),
      drawCalls: info ? info.render.calls : null,
      triangles: info ? info.render.triangles : null,
      programs: info ? info.programs?.length : null,
    };
  }, seconds * 1000);
  console.log(JSON.stringify({ tier, route, viewport: `${width}x${height}`, gpuFlags: !!gpu, ...result }, null, 2));
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
