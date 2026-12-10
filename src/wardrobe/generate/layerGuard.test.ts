import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_ITEMS } from '../registry';
import { generateGarment, type FittedRecipe } from './generate';
import { layeredPositions, planLayers, type LayerPlan } from './layers';
import { prepareBody } from './model';
import { parseRecipe, tuckOf } from './recipe';
import { loadStandInBody } from './testing/standIn';
import { heightAboveSkin, indexSkin, ringOf, tightPositions, type Ring } from './tight';

/**
 * Regression guard for layering. For the styled looks and a matrix of tops x
 * outerwear (catalog recipes when `wardrobe-private` is present, stand-ins
 * otherwise) it builds every garment exactly as the rig does and checks, over
 * the region an outer layer covers: the inner layer stays inside the outer by a
 * clearance, no pressed cloth sits closer to the skin than its layer floor, and
 * the base layer is the innermost cloth.
 */
const model = prepareBody(loadStandInBody());
const skin = indexSkin(model.body);
const items = join(process.cwd(), 'wardrobe-private', 'items');
const tools = join(process.cwd(), 'wardrobe-private', 'tools');
/** The catalog stacks need the private items plus their stack list and looks; otherwise stand-ins run. */
const priv = existsSync(items) && existsSync(join(tools, 'layer-stacks.json')) && existsSync(join(tools, 'looks.mjs'));

type Entry = { name: string; slot: string; recipe: unknown };
const catalog = (slug: string): Entry => {
  const j = JSON.parse(readFileSync(join(items, `${slug}.json`), 'utf8')) as { slot: string; asset: { recipe: unknown } };
  return { name: slug, slot: j.slot, recipe: j.asset.recipe };
};
/**
 * Which catalog items to stack lives with the catalog in the gitignored
 * `wardrobe-private/tools/layer-stacks.json`, so no design names reach git.
 */
interface PrivateStacks {
  matrix: { tops: string[]; outers: string[]; bottom: string };
  dressUnderOuter: [string, string][];
  sabotage: string[];
}
const privateStacks = (): PrivateStacks => JSON.parse(readFileSync(join(tools, 'layer-stacks.json'), 'utf8')) as PrivateStacks;
const base = (): Entry => ({ name: 'base-innerwear', slot: 'base', recipe: (BUILTIN_ITEMS.find((i) => i.id === 'builtin/base-innerwear')!.asset as { recipe: unknown }).recipe });

const STAND_INS: Record<string, Entry> = {
  sweater: { name: 'sweater', slot: 'top', recipe: { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms', 'forearms'], sleeve: 'long', looseness: 0.35, offset: 0.012, hem: 3.35 } },
  tee: { name: 'tee', slot: 'top', recipe: { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms'], sleeve: 'short', looseness: 0.6, offset: 0.02, hem: 3.15 } },
  blazer: { name: 'blazer', slot: 'outerwear', recipe: { shape: 'outer', offset: 0.022, sleeve: 'long', hem: 3.1, open: 0.05, collar: 'notch', lapels: true } },
  bomber: { name: 'bomber', slot: 'outerwear', recipe: { shape: 'outer', offset: 0.032, sleeve: 'long', hem: 3.6, open: 0.03, collar: 'band' } },
  skirt: { name: 'skirt', slot: 'bottom', recipe: { shape: 'skirt', length: 'midi', flare: 0.22, pleats: 36, pleatDepth: 0.02, waist: 4.25 } },
  jeans: { name: 'jeans', slot: 'bottom', recipe: { shape: 'shell', regions: ['belly', 'hips', 'thighs', 'knees', 'calves'], legLength: 'full', offset: 0.008, looseness: 0.12, legFlare: 0.015, top: 4.35 } },
};

function stacks(): { name: string; entries: Entry[] }[] {
  if (!priv) {
    const s = STAND_INS;
    return [
      { name: 'sweater-skirt-blazer', entries: [base(), s.sweater!, s.skirt!, s.blazer!] },
      { name: 'tee-jeans-bomber', entries: [base(), s.tee!, s.jeans!, s.bomber!] },
      { name: 'sweater-jeans-blazer', entries: [base(), s.sweater!, s.jeans!, s.blazer!] },
    ];
  }
  const out: { name: string; entries: Entry[] }[] = [];
  const looks = JSON.parse(execFileSync('node', [join(tools, 'looks.mjs')], { encoding: 'utf8', maxBuffer: 1 << 26 })) as { name: string; outfit: Record<string, { item: string }> }[];
  for (const l of looks) {
    const entries = [base()];
    for (const [slot, w] of Object.entries(l.outfit)) {
      if (!['top', 'bottom', 'dress', 'outerwear', 'legwear'].includes(slot) || !w.item.startsWith('ai/')) continue;
      entries.push(catalog(w.item.slice(3)));
    }
    out.push({ name: l.name, entries });
  }
  const { matrix, dressUnderOuter } = privateStacks();
  for (const top of matrix.tops)
    for (const outer of matrix.outers) out.push({ name: `${top}+${outer}`, entries: [base(), catalog(top), catalog(matrix.bottom), catalog(outer)] });
  for (const [dress, outer] of dressUnderOuter) out.push({ name: `${dress}+${outer}`, entries: [base(), catalog(dress), catalog(outer)] });
  return out;
}

interface Built {
  entry: Entry;
  plan: LayerPlan;
  /** Final positions of every part, with the part's normals. */
  parts: { position: Float32Array; normal: Float32Array; floor: number }[];
  ring: Ring | null;
}

function build(entries: Entry[], sabotage = false): Built[] {
  const garments = entries.map((e) => {
    const parts = generateGarment(model, parseRecipe(e.recipe) as FittedRecipe);
    const all = parts.flatMap((p) => Array.from(p.mesh.position));
    const ys = all.filter((_, i) => i % 3 === 1);
    return { e, parts, all: Float32Array.from(all), hem: Math.min(...ys), top: Math.max(...ys) };
  });
  const plans = planLayers(garments.map((g) => ({ slot: g.e.slot, tucked: tuckOf(parseRecipe(g.e.recipe) as FittedRecipe) === 'in', hemY: g.hem, topY: g.top, ring: () => ringOf(g.all, g.hem) })));
  // `sabotage` reproduces the layering bug this guard exists for: trousers pressed flat to the skin under what is worn over them.
  if (sabotage) garments.forEach((g, i) => { if (g.e.slot === 'bottom') plans[i] = { ...plans[i]!, floor: 0.0005, zones: [{ from: 10, to: 9 }] }; });
  return garments.map((g, i) => ({
    entry: g.e,
    plan: plans[i]!,
    ring: ringOf(g.all, g.hem),
    parts: g.parts.map((p) => {
      const analytic = p.wrap === 'torso';
      const tight = analytic ? null : tightPositions(skin, p.mesh, plans[i]!.floor);
      return { position: layeredPositions(p.mesh.position, tight, plans[i]!, analytic), normal: p.mesh.normal, floor: plans[i]!.floor };
    }),
  }));
}

/** Radial distance from the body's centre line, binned by angle and height, medians per cell. */
function cells(b: Built, cx: number, cz: number): Map<string, number> {
  const bins = new Map<string, number[]>();
  for (const p of b.parts)
    for (let i = 0; i < p.position.length; i += 3) {
      const dx = p.position[i]! - cx, dz = p.position[i + 2]! - cz;
      const key = `${Math.floor((Math.atan2(dx, dz) * 180) / Math.PI / 6)}|${Math.floor(p.position[i + 1]! / 0.02)}`;
      (bins.get(key) ?? bins.set(key, []).get(key)!).push(Math.hypot(dx, dz));
    }
  return new Map([...bins].map(([k, v]) => [k, [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)]!]));
}

const zc = model.body.bones.find((b) => b.role === 'spine')?.position[2] ?? 0;
const cellOf = (x: number, y: number, z: number) => `${Math.floor((Math.atan2(x, z - zc) * 180) / Math.PI / 6)}|${Math.floor(y / 0.02)}`;
const TORSO = (y: number, x: number) => y > 0.95 && y < 1.4 && Math.abs(x) < 0.2;

const pct = (xs: number[], q: number): number => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]! : NaN);

/** Skin heights of a layer's vertices over the torso, from the final (pressed) positions. */
function heights(b: Built): number[] {
  const out: number[] = [];
  for (const p of b.parts)
    for (let i = 0; i < p.position.length; i += 3) {
      if (!TORSO(p.position[i + 1]!, p.position[i]!)) continue;
      const hit = heightAboveSkin(skin, [p.position[i]!, p.position[i + 1]!, p.position[i + 2]!], [p.normal[i]!, p.normal[i + 1]!, p.normal[i + 2]!]);
      if (hit) out.push(hit.height);
    }
  return out;
}

/** How far inside `outer` each covered vertex of `inner` lies, radially from the centre line (positive is inside). */
function insideBy(inner: Built, outer: Built): number[] {
  const oc = cells(outer, 0, zc);
  const ys = outer.parts.flatMap((p) => Array.from(p.position).filter((_, i) => i % 3 === 1));
  const hem = Math.min(...ys);
  // A bottom covers what is tucked under its waistband, not the chest above it.
  const ceiling = outer.entry.slot === 'outerwear' ? Infinity : Math.max(...ys) - 0.05;
  const out: number[] = [];
  for (const p of inner.parts)
    for (let i = 0; i < p.position.length; i += 3) {
      const x = p.position[i]!, y = p.position[i + 1]!, z = p.position[i + 2]!;
      if (y < hem + 0.03 || y > ceiling || !TORSO(y, x)) continue;
      const r = oc.get(cellOf(x, y, z));
      if (r !== undefined) out.push(r - Math.hypot(x, z - zc));
    }
  return out;
}

const COVER = 'a layer worn over another keeps it inside';

/** The checks, as predicates so the guard can be shown to fail on a broken stack. */
function problems(built: Built[]): string[] {
  const found: string[] = [];
  const baseLayer = built.find((b) => b.entry.slot === 'base')!;
  for (const inner of built) {
    if (inner.entry.slot === 'base') continue;
    for (const outer of built) {
      if (outer === inner || outer.plan.rank <= inner.plan.rank) continue;
      const d = insideBy(inner, outer);
      if (d.length < 20) continue;
      const analytic = inner.entry.recipe && (inner.entry.recipe as { shape?: string }).shape === 'skirt';
      if (pct(d, 0.5) < (analytic ? -0.006 : 0.004) || pct(d, 0.1) < (analytic ? -0.06 : -0.06)) found.push(`${inner.entry.name} pokes through ${outer.entry.name} (median ${pct(d, 0.5).toFixed(3)})`);
    }
  }
  const bh = pct(heights(baseLayer), 0.5);
  for (const b of built) {
    const h = heights(b);
    if (h.length < 20) continue;
    // The bulk of a layer sits at or above its floor and above the skin; the thin tail near folds and rims is noise.
    if (pct(h, 0.5) < b.plan.floor - 0.002) found.push(`${b.entry.name} sits below its floor (median ${pct(h, 0.5).toFixed(4)})`);
    // Loose cloth bridging a concave place legitimately reads below the skin's tangent there; only layers that are pressed or fitted can be judged on it.
    const fitted = b.plan.zones.length > 0 || b.entry.slot === 'bottom' || b.entry.slot === 'base';
    if (fitted && pct(h, 0.03) < -0.02) found.push(`${b.entry.name} sinks into the skin`);
    if (b !== baseLayer && pct(h, 0.5) < bh - 0.0005) found.push(`${b.entry.name} lies under the base layer`);
  }
  return found;
}

describe.each(stacks())('layer stack $name', ({ entries }) => {
  it(COVER + ', floors hold and the base layer stays innermost', () => {
    expect(problems(build(entries))).toEqual([]);
  });
});

describe('the guard itself', () => {
  it('flags trousers pressed under the base layer, as in the regression it guards', () => {
    const entries = priv ? [base(), ...privateStacks().sabotage.map(catalog)] : [base(), STAND_INS.tee!, STAND_INS.jeans!, STAND_INS.bomber!];
    expect(problems(build(entries, true)).length).toBeGreaterThan(0);
    expect(problems(build(entries))).toEqual([]);
  });
});
