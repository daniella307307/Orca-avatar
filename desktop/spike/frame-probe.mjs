// Page-side probe, shared by the Electron render task and the system-Chrome comparison (as a string).
// requestAnimationFrame deltas over `ms`, plus the unmasked WebGL renderer string.
export const frameProbeSource = `(async (ms) => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'no-webgl2';
  const deltas = [];
  let last = performance.now();
  const end = last + ms;
  await new Promise((resolve) => {
    const tick = (t) => { deltas.push(t - last); last = t; t < end ? requestAnimationFrame(tick) : resolve(); };
    requestAnimationFrame(tick);
  });
  deltas.shift();
  deltas.sort((a, b) => a - b);
  const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  return { renderer, dpr: devicePixelRatio, frames: deltas.length, meanMs: +mean.toFixed(1), p50Ms: +deltas[Math.floor(deltas.length * 0.5)].toFixed(1),
    p95Ms: +deltas[Math.floor(deltas.length * 0.95)].toFixed(1), fps: +(1000 / mean).toFixed(1) };
})`;
