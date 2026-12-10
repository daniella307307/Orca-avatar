// Garment screenshots: node scripts/wardrobe-shots.mjs [--only=id,id] [--views=Front,Side,Back] [--walk] [--w=1280 --h=800] [--port=5203 | --url=http://localhost:5218 to reuse a running dev server] [--out=dir] [--zoom=n] [--walkframes=6]
// Wears each private item (wardrobe-private/items/*.json) on top of the base layer through the dev-only ?outfit= override
// and saves .shots/wardrobe/<id>-<view>.png. --walk adds a mid-runway-walk shot per item.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(root, 'node_modules/playwright-core/index.mjs'));
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : true;
};
const only = arg('only', '') ? String(arg('only')).split(',') : null;
const views = String(arg('views', 'Front,Side,Back')).split(',');
const walk = arg('walk', false);
const w = Number(arg('w', 1280));
const h = Number(arg('h', 800));
const port = Number(arg('port', 5203));
const wait = Number(arg('wait', 2500));
const zoom = Number(arg('zoom', 0));
const walkFrames = Number(arg('walkframes', 6));
const outDir = path.join(root, '.shots', String(arg('out', 'wardrobe')));

const dir = path.join(root, 'wardrobe-private/items');
const items = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
const chosen = items.filter((i) => !only || only.some((o) => i.id.includes(o)));

const BASE = { base: { item: 'builtin/base-innerwear', variant: 'default' }, hair: { item: 'builtin/stand-in-hair', variant: 'default' } };
const SHOES = { shoes: { item: 'builtin/stand-in-shoes', variant: 'burgundy' } };
/** A plain companion piece for a slot: the first item in that slot and category, by id, so shots stay stable. */
const companion = (slot, category) => {
  const found = items.filter((i) => i.slot === slot && i.categories.includes(category)).sort((a, b) => a.id.localeCompare(b.id))[0];
  return found && { item: found.id, variant: found.variants[0].id };
};
const companionTop = companion('top', 'casual');
const companionBottom = companion('bottom', 'jeans-trousers');
/** What each item is shown with, so a bottom has a top and so on. */
function outfitFor(item) {
  const worn = { item: item.id, variant: item.variants[0].id };
  const out = { ...BASE, [item.slot]: worn };
  for (const c of item.covers ?? []) out[c] = undefined;
  if (item.slot !== 'shoes') Object.assign(out, SHOES);
  if (item.slot === 'makeup-eyes') out['makeup-lips'] = undefined;
  if (item.slot === 'dress') { out.top = undefined; out.bottom = undefined; }
  if (['bottom', 'outerwear'].includes(item.slot) && companionTop) out.top = companionTop;
  if (['top', 'outerwear'].includes(item.slot) && companionBottom) out.bottom = companionBottom;
  return out;
}

const reuse = arg('url', '');
const server = reuse ? null : spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
const url = reuse ? String(reuse) : `http://localhost:${port}`;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500));
}
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu'] });
mkdirSync(outDir, { recursive: true });
try {
  for (const item of chosen) {
    const slug = item.id.replace('/', '__');
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`[${item.id}] [${m.type()}]`, m.text().slice(0, 300)));
    page.on('pageerror', (e) => console.log(`[${item.id}] [pageerror]`, e.message));
    await page.goto(`${url}/muse?quality=high&outfit=${encodeURIComponent(JSON.stringify(outfitFor(item)))}`);
    await page.locator('canvas').waitFor();
    await page.waitForTimeout(wait);
    // Hide the camera bar, HUD and hints so only the 3D stage is in the shot.
    const hideUi = '[class*="_bar_"], [class*="_lookToast_"], [class*="_stageHud_"], [class*="_hint_"] { visibility: hidden !important; }';
    const clean = async (file) => {
      const style = await page.addStyleTag({ content: hideUi });
      await stage.screenshot({ path: file });
      await style.evaluate((n) => n.remove());
    };
    const stage = page.locator('[class*="_stageView_"]').first();
    for (let z = 0; z < zoom; z++) await page.getByRole('button', { name: 'Zoom in' }).click();
    for (const view of views) {
      await page.getByRole('button', { name: view, exact: true }).click({ force: true });
      await page.waitForTimeout(1500);
      await clean(path.join(outDir, `${slug}-${view.toLowerCase()}.png`));
    }
    if (walk) {
      // A real runway show: the store reports the phase, so frames are only kept while she is genuinely walking out.
      await page.getByRole('button', { name: 'Follow runway', exact: true }).click({ force: true });
      await page.waitForTimeout(800);
      await page.getByRole('button', { name: /^runway$/i }).click({ force: true });
      const phase = () => page.evaluate(async () => (await import('/src/avatar/world/runwayShow.ts')).useRunwayShow.getState().phase);
      await page.waitForTimeout(1800);
      for (let f = 0; f < walkFrames; f++) {
        const ph = await phase();
        if (ph !== 'walkingOut' && ph !== 'walkingBack') break;
        await clean(path.join(outDir, `${slug}-walk${f}.png`));
        await page.waitForTimeout(160);
      }
    }
    await page.close();
    console.log('shot', item.id);
  }
} finally {
  await browser.close();
  try { if (server) process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ }
}
