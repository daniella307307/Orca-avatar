import { generateGarment, type FittedRecipe } from './generate';
import { PATTERN_INFO } from './fabric';
import { vertexCount } from './mesh';
import { prepareBody } from './model';
import { parseRecipe } from './recipe';
import { loadStandInBody } from './testing/standIn';

const model = prepareBody(loadStandInBody());

const parts = (recipe: unknown) => generateGarment(model, parseRecipe(recipe) as FittedRecipe);

describe('pattern coordinates', () => {
  it('give every generated vertex finite coordinates, two per vertex', () => {
    for (const r of [
      { shape: 'shell', regions: ['shoulders', 'chest', 'belly', 'upper-arms'], fabric: { pattern: 'stripes' } },
      { shape: 'shell', regions: ['belly', 'hips', 'thighs'], legLength: 'full', top: 4.3, fabric: { pattern: 'denim' } },
      { shape: 'skirt', pleats: 12, fabric: { pattern: 'plaid' } },
    ]) {
      for (const p of parts(r)) {
        expect(p.mesh.uv?.length).toBe(vertexCount(p.mesh) * 2);
        for (const x of p.mesh.uv!) expect(Number.isFinite(x)).toBe(true);
      }
    }
  });

  it('never interpolate across the wrap seam: no triangle spans more than half a repeat round the body', () => {
    const recipe = { shape: 'skirt', length: 'midi', pleats: 16, fabric: { pattern: 'stripes' } };
    const [skirt] = parts(recipe);
    const m = skirt!.mesh;
    const period = 2 * Math.PI * 0.14;
    for (let t = 0; t < m.index.length; t += 3) {
      const u = [0, 1, 2].map((k) => m.uv![m.index[t + k]! * 2]!);
      expect(Math.max(...u) - Math.min(...u)).toBeLessThan(period / 2);
    }
  });

  it('close on whole repeats: the wrap spans exactly the repeats that fit the reference circumference', () => {
    const scale = 0.05;
    const [skirt] = parts({ shape: 'skirt', fabric: { pattern: 'stripes', scale } });
    const m = skirt!.mesh;
    const period = Math.round((2 * Math.PI * 0.14) / scale) * scale;
    const us = Array.from({ length: vertexCount(m) }, (_, v) => m.uv![v * 2]!);
    const span = Math.max(...us) - Math.min(...us);
    expect(Math.abs(span - period)).toBeLessThan(period * 0.05);
  });

  it('a plaid sett covers four scale units', () => {
    expect(PATTERN_INFO.plaid.span).toBe(4);
    expect(PATTERN_INFO.plaid.scale * PATTERN_INFO.plaid.span).toBeGreaterThan(0.06);
    expect(PATTERN_INFO.plaid.scale * PATTERN_INFO.plaid.span).toBeLessThan(0.11);
  });
});
