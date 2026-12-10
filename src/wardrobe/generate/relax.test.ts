import { relaxOutward, vertexCount } from './mesh';
import { prepareBody } from './model';
import { buildShell } from './shell';
import { SHELL_DEFAULTS } from './recipe';
import { loadStandInBody } from './testing/standIn';

const model = prepareBody(loadStandInBody());
const spec = { ...SHELL_DEFAULTS, regions: ['shoulders', 'chest', 'belly', 'upper-arms'] as const, rim: 0, drape: 0 };
const snug = buildShell(model, { ...spec, regions: [...spec.regions] });

describe('relaxed shell', () => {
  const relaxed = relaxOutward(snug, 60, 0.04);

  it('keeps every vertex, index and skin binding exactly as it was', () => {
    expect(vertexCount(relaxed)).toBe(vertexCount(snug));
    expect(Array.from(relaxed.index)).toEqual(Array.from(snug.index));
    expect(Array.from(relaxed.skinIndex)).toEqual(Array.from(snug.skinIndex));
    expect(Array.from(relaxed.skinWeight)).toEqual(Array.from(snug.skinWeight));
  });

  it('only ever moves a vertex outward along its own normal, never past the lift cap', () => {
    let lifted = 0;
    for (let v = 0; v < vertexCount(snug); v++) {
      const d = [0, 1, 2].map((c) => relaxed.position[v * 3 + c]! - snug.position[v * 3 + c]!);
      const along = d[0]! * snug.normal[v * 3]! + d[1]! * snug.normal[v * 3 + 1]! + d[2]! * snug.normal[v * 3 + 2]!;
      expect(along).toBeGreaterThanOrEqual(-1e-6);
      expect(along).toBeLessThanOrEqual(0.04 + 1e-6);
      // No sideways slide: the whole displacement is the normal component.
      expect(Math.hypot(d[0]! - along * snug.normal[v * 3]!, d[1]! - along * snug.normal[v * 3 + 1]!, d[2]! - along * snug.normal[v * 3 + 2]!)).toBeLessThan(1e-5);
      if (along > 0.002) lifted++;
    }
    // It does bridge something (the under-bust and cleavage), but leaves most of the cloth where the body put it.
    expect(lifted).toBeGreaterThan(20);
    expect(lifted).toBeLessThan(vertexCount(snug) * 0.5);
  });

  it('is deterministic and leaves normals unit length', () => {
    const again = relaxOutward(snug, 60, 0.04);
    expect(Array.from(again.position)).toEqual(Array.from(relaxed.position));
    for (let v = 0; v < vertexCount(relaxed); v++) expect(Math.hypot(relaxed.normal[v * 3]!, relaxed.normal[v * 3 + 1]!, relaxed.normal[v * 3 + 2]!)).toBeCloseTo(1, 4);
  });

  it('does nothing for zero iterations', () => {
    expect(relaxOutward(snug, 0, 0.04)).toBe(snug);
  });

  it('a recipe with drape 0 is the snug shell, and the default drapes it', () => {
    const draped = buildShell(model, { ...spec, regions: [...spec.regions], drape: 0.7 });
    expect(Array.from(draped.position)).not.toEqual(Array.from(snug.position));
  });
});
