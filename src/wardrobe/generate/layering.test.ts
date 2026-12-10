import { generateGarment, type FittedRecipe } from './generate';
import { vertexCount, type GarmentMesh } from './mesh';
import { prepareBody } from './model';
import { parseRecipe, tuckOf } from './recipe';
import { heightAboveSkin, indexSkin, OUTER_MIN_OFFSET, tightPositions, TIGHT_OFFSET } from './tight';
import { loadStandInBody } from './testing/standIn';

const model = prepareBody(loadStandInBody());
const skin = indexSkin(model.body);
// Generic fixtures, not catalog designs: the catalog itself is covered by layerGuard.test.ts.
const TOPS: Record<string, unknown> = {
  sweater: { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms', 'forearms'], sleeve: 'long', looseness: 0.8, offset: 0.012, hem: 3.2, fabric: { pattern: 'knit' } },
  blouse: { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms', 'forearms'], sleeve: 'long', looseness: 0.4, hem: 3.0 },
  'boxy-tee': { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms'], sleeve: 'short', looseness: 0.6, offset: 0.02, hem: 3.15 },
};
const OUTERS: Record<string, unknown> = {
  blazer: { shape: 'outer', offset: 0.022, sleeve: 'long', hem: 3.1, open: 0.05, collar: 'notch', lapels: true },
  bomber: { shape: 'outer', offset: 0.012, sleeve: 'long', hem: 3.0, open: 0.0, collar: 'band' },
  hoodie: { shape: 'outer', offset: 0.04, sleeve: 'long', hood: true, collar: 'none', lapels: false, open: 0 },
};

const mesh = (r: unknown, i = 0): GarmentMesh => generateGarment(model, parseRecipe(r) as FittedRecipe)[i]!.mesh;
const skinHeights = (m: GarmentMesh, positions: Float32Array): number[] => {
  const out: number[] = [];
  for (let v = 0; v < vertexCount(m); v += 3) {
    const hit = heightAboveSkin(skin, [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!], [m.normal[v * 3]!, m.normal[v * 3 + 1]!, m.normal[v * 3 + 2]!]);
    if (hit) out.push(hit.height);
  }
  return out;
};

const pct = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

describe('layering', () => {
  it('presses an inner layer onto the skin without ever moving it outward', () => {
    const top = mesh(TOPS.sweater);
    const tight = tightPositions(skin, top);
    let pressed = 0;
    for (let v = 0; v < vertexCount(top); v++) {
      const a = top.position[v * 3 + 1]!, b = tight[v * 3 + 1]!;
      expect(Number.isFinite(b)).toBe(true);
      if (Math.abs(a - b) > 1e-4) pressed++;
    }
    expect(pressed).toBeGreaterThan(vertexCount(top) * 0.2);
    const heights = skinHeights(top, tight);
    expect(pct(heights, 0.95)).toBeLessThan(TIGHT_OFFSET + 0.008);
  });

  describe.each(Object.keys(OUTERS))('under %s', (outerName) => {
    it.each(Object.keys(TOPS))('keeps %s inside it with a clearance', (topName) => {
      const inner = mesh(TOPS[topName]);
      const tight = tightPositions(skin, inner);
      const outer = mesh(OUTERS[outerName]);
      const innerH = skinHeights(inner, tight);
      const outerH = skinHeights(outer, outer.position);
      // Rim strips fold back under the cloth edge, so the outer layer is judged at its median height.
      expect(pct(outerH, 0.5)).toBeGreaterThan(OUTER_MIN_OFFSET - 0.004);
      expect(pct(outerH, 0.5)).toBeGreaterThan(pct(innerH, 0.95) + 0.008);
    });
  });

  it('keeps a tucked blouse inside the front of a pencil skirt', () => {
    const blouse = mesh(TOPS.blouse);
    const skirt = mesh({ shape: 'skirt', length: 'midi', flare: 0.07, waist: 4.2 });
    const tight = tightPositions(skin, blouse);
    const front = model.body.landmarks.front;
    const skirtTop = Math.max(...Array.from({ length: vertexCount(skirt) }, (_, v) => skirt.position[v * 3 + 1]!));
    // Skirt vertices on the front of the body, binned by height: how far forward the skirt reaches near the centre line.
    const reach = new Map<number, number>();
    for (let u = 0; u < vertexCount(skirt); u++) {
      if (Math.abs(skirt.position[u * 3]!) > 0.03 || skirt.position[u * 3 + 2]! * front <= 0) continue;
      const bin = Math.round(skirt.position[u * 3 + 1]! / 0.01);
      reach.set(bin, Math.max(reach.get(bin) ?? -1, skirt.position[u * 3 + 2]! * front));
    }
    let checked = 0;
    for (let v = 0; v < vertexCount(blouse); v++) {
      const x = tight[v * 3]!, y = tight[v * 3 + 1]!, z = tight[v * 3 + 2]!;
      if (Math.abs(x) > 0.03 || z * front <= 0 || y > skirtTop - 0.02 || y < skirtTop - 0.12) continue;
      const r = reach.get(Math.round(y / 0.01));
      if (r === undefined) continue;
      checked++;
      expect(z * front).toBeLessThan(r);
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('tuck', () => {
  const shell = (extra: object) => parseRecipe({ shape: 'shell', regions: ['chest', 'belly'], ...extra })!;
  it('hangs loose cloth out and tucks fitted cloth in unless the recipe says otherwise', () => {
    expect(tuckOf(shell({ looseness: 0.35 }))).toBe('in');
    expect(tuckOf(shell({ looseness: 1.5 }))).toBe('out');
    expect(tuckOf(shell({ looseness: 1.5, tuck: 'in' }))).toBe('in');
    expect(tuckOf(shell({ looseness: 0, tuck: 'out' }))).toBe('out');
  });
  it('rejects a tuck that is not in or out', () => {
    expect(parseRecipe({ shape: 'shell', regions: ['chest'], tuck: 'sideways' })).toBeNull();
  });
  it('only reads the shell of a composite', () => {
    const skirt = { shape: 'skirt', length: 'midi' };
    expect(tuckOf(parseRecipe({ shape: 'composite', parts: [skirt, { shape: 'shell', regions: ['chest'], tuck: 'out' }] })!)).toBe('out');
    expect(tuckOf(parseRecipe({ shape: 'skirt', length: 'midi' })!)).toBe('in');
  });
});
