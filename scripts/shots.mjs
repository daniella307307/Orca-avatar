// Screenshot helper: node scripts/shots.mjs --name=atelier --tier=high [--w=1280 --h=800] [--gpu]
//   [--preset="Side"] [--runway=4500] [--env=pastel-twilight] [--wait=3000]
// Saves .shots/<name>-<tier>-<w>x<h>.png. --gpu uses the Intel GPU through Vulkan; the default is SwiftShader.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(root, 'node_modules/playwright-core/index.mjs'));
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : true;
};
const name = arg('name', 'shot');
const tier = arg('tier', 'high');
const w = Number(arg('w', 1280));
const h = Number(arg('h', 800));
const gpu = arg('gpu', false);
const wait = Number(arg('wait', 4000));
const preset = arg('preset', '');
const runway = Number(arg('runway', 0));
const env = arg('env', '');
const port = Number(arg('port', 5202));
const stage = arg('stage', false);

const server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
const url = `http://localhost:${port}`;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500));
}
const args = gpu
  ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args });
try {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${m.type()}]`, m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`${url}/muse?quality=${tier}`);
  await page.locator('canvas').waitFor();
  if (env) await page.getByRole('button', { name: env }).click();
  await page.waitForTimeout(wait);
  if (preset) { await page.getByRole('button', { name: preset }).click(); await page.waitForTimeout(wait / 2); }
  if (runway) { await page.getByRole('button', { name: /runway/i }).first().click(); await page.waitForTimeout(runway); }
  mkdirSync(path.join(root, '.shots'), { recursive: true });
  const file = path.join(root, '.shots', `${name}-${tier}-${w}x${h}.png`);
  if (stage) await page.locator('section[aria-label*="world"]').screenshot({ path: file });
  else await page.screenshot({ path: file });
  console.log(file);
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ }
}
