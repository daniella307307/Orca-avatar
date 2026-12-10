import type { BodyRegion } from '../types';
import type { GarmentPart, BodyModel } from './model';
import { SHELL_DEFAULTS, type CompositePart, type GarmentRecipe, type OuterRecipe, type ShellRecipe } from './recipe';
import { buildShell } from './shell';
import { buildSkirt } from './skirt';
import { buildOuter } from './outer';
import { buildShoe } from './shoe';
import { vertexCount } from './mesh';
import { PATTERN_INFO } from './fabric';
import { attachPatternUv } from './patternUv';

const RIM = 0.003;

function shellPart(model: BodyModel, r: ShellRecipe): GarmentPart {
  const mesh = buildShell(model, { ...r, rim: RIM, drape: r.drape ?? SHELL_DEFAULTS.drape });
  return { mesh, tone: 'primary', fabric: r.fabric, outline: true };
}

/** Body-fitted recipes. Rigid recipes are mounted on a bone instead and handled by the renderer. */
export type FittedRecipe = Exclude<GarmentRecipe, { shape: 'rigid' }>;

/** Marks the primary-tone parts of a recipe with the variant colour it picks. */
const withColor = (parts: GarmentPart[], colorIndex: number | undefined): GarmentPart[] => (colorIndex ? parts.map((p) => (p.tone === 'primary' ? { ...p, colorIndex } : p)) : parts);

function partsFor(model: BodyModel, r: ShellRecipe | CompositePart | OuterRecipe | FittedRecipe, tuck = false): GarmentPart[] {
  switch (r.shape) {
    case 'shell':
      return withColor([shellPart(model, r)], r.colorIndex);
    case 'skirt':
      return withColor([{ mesh: buildSkirt(model, r, { tuck }), tone: 'primary', fabric: r.fabric, outline: true, wrap: 'torso' }], r.colorIndex);
    case 'outer':
      return withColor(buildOuter(model, r), r.colorIndex);
    case 'shoe':
      return buildShoe(model, r);
    case 'composite':
      return r.parts.flatMap((p, _i, all) => partsFor(model, p, all.some((q) => q.shape === 'shell')));
    default:
      return [];
  }
}

/**
 * Turns a fitted recipe into skinned garment parts. Pure and deterministic: the
 * same body and recipe always give the same vertices.
 */
export function generateGarment(model: BodyModel, recipe: FittedRecipe): GarmentPart[] {
  return partsFor(model, recipe)
    .filter((p) => vertexCount(p.mesh) > 0)
    .map((p) => {
      const pattern = p.tone === 'primary' ? p.fabric : { pattern: 'solid' as const };
      const info = PATTERN_INFO[pattern.pattern];
      const scale = (pattern.scale ?? info.scale) * info.span;
      return { ...p, mesh: attachPatternUv(model, p.mesh, scale, p.wrap === 'torso') };
    });
}

export type { BodyRegion };
