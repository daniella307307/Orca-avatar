import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateGarment, type FittedRecipe } from './generate';
import { vertexCount } from './mesh';
import { prepareBody } from './model';
import { parseRecipe } from './recipe';
import { loadStandInBody } from './testing/standIn';

const model = prepareBody(loadStandInBody());
const dir = process.env.WARDROBE_ITEMS ?? join(process.cwd(), 'wardrobe-private', 'items');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];

describe('additive recipe parameters', () => {
  it('accepts the wider looseness range, a per-part colour and a coat length, and rejects bad values', () => {
    expect(parseRecipe({ shape: 'shell', regions: ['chest'], looseness: 2.5 })).not.toBeNull();
    expect(parseRecipe({ shape: 'shell', regions: ['chest'], looseness: 2.6 })).toBeNull();
    expect(parseRecipe({ shape: 'skirt', colorIndex: 1 })).toMatchObject({ colorIndex: 1 });
    expect(parseRecipe({ shape: 'skirt', colorIndex: 4 })).toBeNull();
    expect(parseRecipe({ shape: 'outer', length: 'knee' })).toMatchObject({ length: 'knee' });
    expect(parseRecipe({ shape: 'outer', length: 'toes' })).toBeNull();
    expect(parseRecipe({ shape: 'outer' })).toMatchObject({ length: 'hip' });
    expect(parseRecipe({ shape: 'shell', regions: ['chest'], fabric: { pattern: 'plaid', scale: 0.01 } })).not.toBeNull();
  });

  it('builds a long coat as body plus an open panel weighted to the legs', () => {
    const recipe = parseRecipe({ shape: 'outer', length: 'calf', open: 0.05 }) as FittedRecipe;
    const parts = generateGarment(model, recipe);
    const panel = parts[parts.length - 1]!;
    expect(panel.wrap).toBe('torso');
    expect(Math.min(...Array.from({ length: vertexCount(panel.mesh) }, (_, v) => panel.mesh.position[v * 3 + 1]!))).toBeLessThan(model.body.landmarks.kneeY);
  });

  it('loose cloth never lies inside the snug layer under it', () => {
    const snug = generateGarment(model, parseRecipe({ shape: 'shell', regions: ['chest', 'belly'], offset: 0.004 }) as FittedRecipe)[0]!.mesh;
    const loose = generateGarment(model, parseRecipe({ shape: 'shell', regions: ['chest', 'belly'], looseness: 2 }) as FittedRecipe)[0]!.mesh;
    const ymax = (m: typeof snug) => Math.max(...Array.from({ length: vertexCount(m) }, (_, v) => m.position[v * 3 + 1]!));
    expect(vertexCount(loose)).toBeGreaterThan(0);
    expect(Math.abs(ymax(loose) - ymax(snug))).toBeLessThan(0.1);
  });
});

describe.skipIf(files.length === 0)('every private recipe still parses and builds', () => {
  it.each(files)('%s', (f) => {
    const item = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { asset?: { kind?: string; recipe?: unknown } };
    if (item.asset?.kind !== 'generated') return;
    const recipe = parseRecipe(item.asset.recipe);
    expect(recipe, f).not.toBeNull();
    if (recipe!.shape === 'rigid') return;
    for (const p of generateGarment(model, recipe as FittedRecipe)) {
      const n = vertexCount(p.mesh);
      for (const i of p.mesh.index) expect(i).toBeLessThan(n);
      for (const j of p.mesh.skinIndex) expect(j).toBeLessThan(model.body.bones.length);
      expect(p.mesh.position.every(Number.isFinite)).toBe(true);
    }
  });
});
