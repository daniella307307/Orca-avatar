import { generateGarment, type FittedRecipe } from './generate';
import { vertexCount, type GarmentMesh } from './mesh';
import { prepareBody } from './model';
import { parseRecipe } from './recipe';
import { loadStandInBody } from './testing/standIn';

const model = prepareBody(loadStandInBody());
const L = model.body.landmarks;

const RECIPES: Record<string, unknown> = {
  shell: { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms'], sleeve: 'short', hem: 4.5 },
  jeans: { shape: 'shell', regions: ['belly', 'hips', 'thighs'], legLength: 'full', top: 4.3, legFlare: 0.03 },
  skirt: { shape: 'skirt', length: 'mini', pleats: 12, flare: 0.1 },
  tiered: { shape: 'skirt', length: 'midi', tiers: 3, flare: 0.2 },
  floor: { shape: 'skirt', length: 'floor', flare: 0.25 },
  blazer: { shape: 'outer', collar: 'notch', lapels: true, open: 0.05 },
  hoodie: { shape: 'outer', hood: true, collar: 'none', lapels: false, open: 0 },
  sneaker: { shape: 'shoe', heel: 'sneaker' },
  stiletto: { shape: 'shoe', heel: 'stiletto', shaft: 'ankle' },
  gown: { shape: 'composite', parts: [{ shape: 'shell', regions: ['shoulders', 'chest', 'belly'], shoulders: 'strapless', sleeve: 'none' }, { shape: 'skirt', length: 'floor' }] },
};

const build = (name: string): GarmentMesh[] => {
  const recipe = parseRecipe(RECIPES[name]);
  expect(recipe, name).not.toBeNull();
  return generateGarment(model, recipe as FittedRecipe).map((p) => p.mesh);
};

describe.each(Object.keys(RECIPES))('generated %s', (name) => {
  const meshes = build(name);

  it('has geometry, valid indices and normalised skin weights bound to real joints', () => {
    expect(meshes.length).toBeGreaterThan(0);
    for (const m of meshes) {
      const n = vertexCount(m);
      expect(n).toBeGreaterThan(20);
      expect(m.index.length % 3).toBe(0);
      for (const i of m.index) expect(i).toBeLessThan(n);
      for (const j of m.skinIndex) expect(j).toBeLessThan(model.body.bones.length);
      for (let v = 0; v < n; v++) {
        const w = m.skinWeight.subarray(v * 4, v * 4 + 4);
        expect(w[0]! + w[1]! + w[2]! + w[3]!).toBeCloseTo(1, 3);
      }
      for (const x of m.position) expect(Number.isFinite(x)).toBe(true);
      for (const x of m.normal) expect(Number.isFinite(x)).toBe(true);
    }
  });

  it('is deterministic', () => {
    const again = build(name);
    expect(again.map((m) => Array.from(m.position))).toEqual(meshes.map((m) => Array.from(m.position)));
  });
});

describe('skirt fit', () => {
  it('ends at the length it names and never narrows below the hips', () => {
    const hemOf = (name: string) => Math.min(...build(name).flatMap((m) => Array.from({ length: vertexCount(m) }, (_, v) => m.position[v * 3 + 1]!)));
    expect(hemOf('skirt')).toBeLessThan(L.crotchY);
    expect(hemOf('skirt')).toBeGreaterThan(L.kneeY);
    expect(hemOf('tiered')).toBeLessThan(L.kneeY);
    expect(hemOf('floor')).toBeLessThan(L.ankleY);
    const [mini] = build('skirt');
    const hips = Math.max(...Array.from({ length: vertexCount(mini!) }, (_, v) => Math.abs(mini!.position[v * 3]!)));
    expect(hips).toBeGreaterThan(0.13);
  });

  it('is weighted to the hips at the waist and shares the hem between hips and thighs, never the shins', () => {
    const [skirt] = build('floor');
    const hipsBone = model.body.bones.findIndex((b) => b.role === 'hips');
    const topY = Math.max(...Array.from({ length: vertexCount(skirt!) }, (_, v) => skirt!.position[v * 3 + 1]!));
    let atTop = 0, atHem = 0, topN = 0, hemN = 0;
    for (let v = 0; v < vertexCount(skirt!); v++) {
      const y = skirt!.position[v * 3 + 1]!;
      const hipsW = Array.from(skirt!.skinIndex.subarray(v * 4, v * 4 + 4)).reduce((s, j, k) => s + (j === hipsBone ? skirt!.skinWeight[v * 4 + k]! : 0), 0);
      if (y > topY - 0.02) (atTop += hipsW), topN++;
      if (y < L.floorY + 0.1) (atHem += hipsW), hemN++;
    }
    expect(atTop / topN).toBeGreaterThan(0.9);
    expect(atHem / hemN).toBeLessThan(0.7);
    expect(atHem / hemN).toBeGreaterThan(0.3);
    // A hem that followed a bent knee would trail out behind her: no lower-leg influence at all.
    const shins = new Set(model.body.bones.flatMap((b, i) => (/LowerLeg|Foot|Toes/.test(b.role) ? [i] : [])));
    for (let v = 0; v < vertexCount(skirt!); v++) for (let k = 0; k < 4; k++) if (skirt!.skinWeight[v * 4 + k]! > 0) expect(shins.has(skirt!.skinIndex[v * 4 + k]!)).toBe(false);
  });
});

describe('shoes', () => {
  it('reach the floor and have a separately coloured sole', () => {
    const parts = generateGarment(model, parseRecipe(RECIPES.sneaker) as FittedRecipe);
    expect(parts.map((p) => p.tone)).toEqual(['primary', 'secondary']);
    const minY = Math.min(...parts.flatMap((p) => Array.from({ length: vertexCount(p.mesh) }, (_, v) => p.mesh.position[v * 3 + 1]!)));
    expect(minY).toBeLessThan(L.floorY + 0.01);
  });

  it('a stiletto pinches the rear of the sole narrower than a sneaker', () => {
    const widthAtFloor = (name: string) => {
      // Footprint width at the heel: x spread of one foot's vertices low down, in the rear third.
      const pts = build(name).flatMap((m) => Array.from({ length: vertexCount(m) }, (_, v) => ({ x: m.position[v * 3]!, y: m.position[v * 3 + 1]!, z: m.position[v * 3 + 2]! * L.front })));
      const foot = pts.filter((p) => p.x < 0 && p.y < L.floorY + 0.015);
      const zs = foot.map((p) => p.z);
      const zLo = Math.min(...zs), zHi = Math.max(...zs);
      const heel = foot.filter((p) => p.z < zLo + (zHi - zLo) * 0.2).map((p) => p.x);
      return Math.max(...heel) - Math.min(...heel);
    };
    expect(widthAtFloor('stiletto')).toBeLessThan(widthAtFloor('sneaker') * 0.85);
  });
});

describe('outer layers', () => {
  it('a jacket stands off the body further than a tee and leaves the front open', () => {
    const [tee] = build('shell');
    const [jacket] = build('blazer');
    const frontGap = (m: GarmentMesh) => {
      let n = 0;
      for (let v = 0; v < vertexCount(m); v++) if (Math.abs(m.position[v * 3]!) < 0.012 && (m.position[v * 3 + 2]! - 0) * L.front > 0.05 && m.position[v * 3 + 1]! > L.waistY + 0.05 && m.position[v * 3 + 1]! < L.armpitY - 0.1) n++;
      return n;
    };
    expect(frontGap(jacket!)).toBe(0);
    expect(frontGap(tee!)).toBeGreaterThan(0);
  });

  it('adds collar, lapel and hood pieces only when asked', () => {
    expect(build('blazer').length).toBe(3);
    expect(build('hoodie').length).toBe(2);
  });
});
