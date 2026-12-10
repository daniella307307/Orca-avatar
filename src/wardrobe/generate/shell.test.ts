import { prepareBody } from './model';
import { buildShell, type ShellSpec } from './shell';
import { vertexCount } from './mesh';
import { loadStandInBody } from './testing/standIn';

const model = prepareBody(loadStandInBody());
const L = model.body.landmarks;

const tee: ShellSpec = {
  regions: ['shoulders', 'chest', 'belly', 'hips', 'upper-arms'],
  offset: 0.006, looseness: 0, neckline: { depth: 0.03, backDepth: 0.02, width: 0.07 }, shoulders: 'full', sleeve: 'short', sleeveFlare: 0,
  legLength: 'none', legCut: 0, legFlare: 0, hem: 3.4, top: 7, rim: 0.003,
};

function bounds(m: { position: Float32Array }, axis: 0 | 1 | 2) {
  let lo = Infinity, hi = -Infinity;
  for (let i = axis; i < m.position.length; i += 3) { lo = Math.min(lo, m.position[i]!); hi = Math.max(hi, m.position[i]!); }
  return { lo, hi };
}

describe('buildShell', () => {
  const mesh = buildShell(model, tee);

  it('produces a valid skinned mesh', () => {
    const n = vertexCount(mesh);
    expect(n).toBeGreaterThan(300);
    expect(mesh.index.length % 3).toBe(0);
    for (const i of mesh.index) expect(i).toBeLessThan(n);
    for (const j of mesh.skinIndex) expect(j).toBeLessThan(model.body.bones.length);
    for (let v = 0; v < n; v++) {
      const sum = mesh.skinWeight[v * 4]! + mesh.skinWeight[v * 4 + 1]! + mesh.skinWeight[v * 4 + 2]! + mesh.skinWeight[v * 4 + 3]!;
      expect(sum).toBeCloseTo(1, 3);
    }
    for (const p of mesh.position) expect(Number.isFinite(p)).toBe(true);
  });

  it('is deterministic', () => {
    const again = buildShell(model, tee);
    expect(Array.from(again.position)).toEqual(Array.from(mesh.position));
    expect(Array.from(again.index)).toEqual(Array.from(mesh.index));
  });

  it('stops at the hem and the sleeve and never reaches the legs', () => {
    const y = bounds(mesh, 1);
    expect(y.lo).toBeGreaterThan(L.crotchY - 0.02);
    expect(y.lo).toBeLessThan(L.waistY);
    expect(y.hi).toBeLessThan(L.neckBaseY + 0.02);
    const x = bounds(mesh, 0);
    expect(x.hi).toBeLessThan(L.elbowX);
    expect(x.hi).toBeGreaterThan(L.shoulderX + 0.05);
  });

  it('sits outside the skin, about `offset` away', () => {
    const { position } = model.body;
    const bodyN = position.length / 3;
    const dists: number[] = [];
    for (let v = 0; v < vertexCount(mesh); v += 5) {
      let best = Infinity;
      for (let b = 0; b < bodyN; b++) {
        const d = Math.hypot(mesh.position[v * 3]! - position[b * 3]!, mesh.position[v * 3 + 1]! - position[b * 3 + 1]!, mesh.position[v * 3 + 2]! - position[b * 3 + 2]!);
        if (d < best) best = d;
      }
      dists.push(best);
    }
    dists.sort((a, b) => a - b);
    expect(dists[Math.floor(dists.length * 0.02)]!).toBeGreaterThan(tee.offset * 0.25);
    expect(dists[Math.floor(dists.length * 0.5)]!).toBeLessThan(tee.offset * 1.6);
  });

  it('a longer sleeve and a lower hem cover more', () => {
    const long = buildShell(model, { ...tee, regions: [...tee.regions, 'forearms'], sleeve: 'long', hem: 2.8 });
    expect(bounds(long, 0).hi).toBeGreaterThan(bounds(mesh, 0).hi + 0.15);
    expect(bounds(long, 1).lo).toBeLessThan(bounds(mesh, 1).lo - 0.05);
  });

  it('leg lengths end where they say, and jeans keep a waistband', () => {
    const jeans: ShellSpec = { ...tee, regions: ['hips', 'belly', 'thighs', 'knees', 'calves'], legLength: 'full', top: 4.2, sleeve: 'none' };
    const m = buildShell(model, jeans);
    const y = bounds(m, 1);
    expect(y.lo).toBeGreaterThan(L.ankleY - 0.1);
    expect(y.lo).toBeLessThan(L.ankleY + 0.02);
    expect(y.hi).toBeGreaterThan(L.waistY);
    expect(y.hi).toBeLessThan(L.underBustY);
    const shorts = buildShell(model, { ...jeans, legLength: 'shorts' });
    expect(bounds(shorts, 1).lo).toBeGreaterThan(L.kneeY + 0.2);
  });

  it('a strapless top has no shoulders and a camisole has straps', () => {
    const strapless = buildShell(model, { ...tee, shoulders: 'strapless', sleeve: 'none' });
    expect(bounds(strapless, 1).hi).toBeLessThan(L.armpitY);
    const cami = buildShell(model, { ...tee, shoulders: 'straps', sleeve: 'none', neckline: { depth: 0.08, backDepth: 0.05, width: 0.07 } });
    expect(bounds(cami, 1).hi).toBeGreaterThan(L.armpitY + 0.05);
    let inOpening = 0;
    for (let v = 0; v < vertexCount(cami); v++) if (cami.position[v * 3 + 1]! > L.armpitY + 0.07 && Math.abs(cami.position[v * 3]!) < 0.06) inOpening++;
    expect(inOpening).toBe(0);
  });
});
