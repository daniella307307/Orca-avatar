// Frame-time probe: node scripts/perf.mjs [--tier=high] [--gpu] [--seconds=5] [--route=/muse] [--runway]
// Starts its own vite server, loads /muse?quality=<tier>, samples requestAnimationFrame
// deltas, and prints mean/p95 frame ms plus the WebGL renderer so you know whether the
// number came from SwiftShader (CPU) or a real GPU.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = process.env.PERF_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(root, 'node_modules/playwright-core/index.mjs'));

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : true;
};
const tier = arg('tier', 'high');
const gpu = arg('gpu', false);
const seconds = Number(arg('seconds', 5));
const route = arg('route', '/muse');
const extra = arg('extra', ''); // e.g. --extra="&shadows=none&reflections=none"
const port = Number(arg('port', 5201));
const repeat = Number(arg('repeat', 1));
const width = Number(arg('width', 1280));
const height = Number(arg('height', 800));

async function measure(ms) {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const info = window.__orcaRenderer?.info;
    if (info) { info.autoReset = false; info.reset(); }
    // CPU time spent inside renderer.render (submitting work). If this is close to the frame time we are CPU-bound; if far below, GPU-bound.
    const renderer = window.__orcaRenderer;
    let cpuRender = 0;
    const originalRender = renderer.render.bind(renderer);
    renderer.render = (...a) => { const t0 = performance.now(); originalRender(...a); cpuRender += performance.now() - t0; };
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
      renderer: rendererName,
      frames: deltas.length,
      cpuRenderMsPerFrame: +(cpuRender / deltas.length).toFixed(2),
      meanMs: +mean.toFixed(1),
      p95Ms: +deltas[Math.floor(deltas.length * 0.95)].toFixed(1),
      fps: +(1000 / mean).toFixed(1),
      // Summed over every render pass of every view, per animation frame (reflectors and shadow maps included).
      drawCallsPerFrame: info ? Math.round(info.render.calls / deltas.length) : null,
      trianglesPerFrame: info ? Math.round(info.render.triangles / deltas.length) : null,
      programs: info ? info.programs?.length : null,
    };
  }

const server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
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
  const runs = [];
  for (let r = 0; r < repeat; r++) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`${url}${route}?quality=${tier}${extra}`);
    await page.locator('canvas').waitFor();
    await page.waitForTimeout(6000); // model load + shader compile
    runs.push(await page.evaluate(measure, seconds * 1000));
    await page.close();
  }
  runs.sort((a, b) => a.meanMs - b.meanMs);
  const median = runs[Math.floor(runs.length / 2)];
  console.log(JSON.stringify({ tier, route, extra, viewport: `${width}x${height}`, gpuFlags: !!gpu, repeat, allMeanMs: runs.map((x) => x.meanMs), ...median }, null, 2));
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ }
}
