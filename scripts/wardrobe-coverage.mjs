// node scripts/wardrobe-coverage.mjs: prints counts per category and aesthetic for the private wardrobe
// (wardrobe-private/items/*.json, read at runtime), plus whether each aesthetic can dress a full outfit.
// Prints only counts, so the output is safe to paste anywhere.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'wardrobe-private/items');
const types = readFileSync(path.join(root, 'src/wardrobe/types.ts'), 'utf8');
const list = (name) => [...types.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const CATEGORIES = list('CATEGORIES');
const AESTHETICS = list('AESTHETICS');

const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
if (files.length === 0) {
  console.log('No private wardrobe items found.');
  process.exit(0);
}
const items = files.map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));

const cell = (v, w) => String(v || '.').padStart(w);
const abbr = (a) => a.slice(0, 5);
console.log(`${items.length} items\n`);
console.log('category'.padEnd(16) + cell('all', 4) + AESTHETICS.map((a) => cell(abbr(a), 6)).join(''));
for (const c of CATEGORIES) {
  const inCat = items.filter((i) => i.categories.includes(c));
  console.log(c.padEnd(16) + cell(inCat.length, 4) + AESTHETICS.map((a) => cell(inCat.filter((i) => i.aesthetics.includes(a)).length, 6)).join(''));
}
console.log('\naesthetic outfit check (dress or top+bottom, shoes, an accessory)');
const ACCESSORY = ['bag', 'necklace', 'earrings', 'bracelet', 'watch', 'eyewear', 'hat', 'hair-accessory'];
for (const a of AESTHETICS) {
  const has = (...slots) => items.some((i) => i.aesthetics.includes(a) && slots.includes(i.slot));
  const body = has('dress') || (has('top') && has('bottom'));
  const n = items.filter((i) => i.aesthetics.includes(a)).length;
  const ok = body && has('shoes') && has(...ACCESSORY);
  console.log(`${a.padEnd(15)} ${String(n).padStart(3)} items  ${ok ? 'complete' : 'INCOMPLETE'}`);
}
const slots = {};
for (const i of items) slots[i.slot] = (slots[i.slot] ?? 0) + 1;
console.log('\nby slot: ' + Object.entries(slots).map(([s, n]) => `${s} ${n}`).join(', '));
const few = items.filter((i) => i.variants.length < 2 && i.asset.kind !== 'face-layer').length;
console.log(`items with fewer than 2 colourways: ${few}`);
