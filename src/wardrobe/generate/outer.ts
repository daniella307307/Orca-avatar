import type { GarmentPart, BodyModel } from './model';
import { OUTER_DEFAULTS, type OuterRecipe } from './recipe';
import { addRim, levelY, type GarmentMesh } from './mesh';
import { buildShellCore } from './shell';
import { buildSkirt } from './skirt';
import { OUTER_MIN_OFFSET } from './tight';
import { buildTrim, lapelPatch } from './trim';

/**
 * The open-front layer: a looser, thicker shell with a gap down the front,
 * plus collar, lapels and hood as separate skinned pieces on the same cloth.
 */
export function buildOuter(model: BodyModel, recipe: OuterRecipe): GarmentPart[] {
  // An outer layer always stands far enough off the skin to clear the compressed layer under it.
  const r = { ...recipe, offset: Math.max(recipe.offset, OUTER_MIN_OFFSET) };
  const core = buildShellCore(model, {
    regions: ['shoulders', 'chest', 'belly', 'hips', 'upper-arms', 'forearms'],
    offset: r.offset,
    looseness: 0,
    neckline: { depth: 0, backDepth: 0, width: 0.05 },
    shoulders: 'full',
    sleeve: r.sleeve,
    sleeveFlare: r.sleeve === 'none' ? 0 : 0.012,
    legLength: 'none',
    legCut: 0,
    legFlare: 0,
    hem: r.hem,
    top: 7,
    open: r.open,
    rim: 0.005,
    drape: r.drape ?? OUTER_DEFAULTS.drape,
    // A tailored jacket has padded shoulders and rounded front corners; a hoodie and a plain cardigan do not.
    shoulderPad: r.lapels ? 0.012 : 0,
    cutaway: r.lapels && r.open > 0 ? 0.06 : 0,
  });
  const part = (mesh: ReturnType<typeof buildShellCore>, tone: GarmentPart['tone'] = 'primary'): GarmentPart => ({ mesh, tone, fabric: r.fabric, outline: true });
  const parts = [part(addRim(core, 0.005))];
  if (r.collar !== 'none') parts.push(part(buildTrim(model, r.collar, r.open), 'trim'));
  if (r.lapels) parts.push(part(lapelPatch(model, core, r.open), 'trim'));
  if (r.hood) parts.push(part(buildTrim(model, 'hood', r.open, r.offset + 0.012)));
  if (r.length && r.length !== 'hip') parts.push({ mesh: coatPanel(model, r), tone: 'primary', fabric: r.fabric, outline: true, wrap: 'torso' });
  return parts;
}

/** The skirt-like panel of a long coat: hung from the hips under the body's hem, open down the front, weighted to the thighs. */
function coatPanel(model: BodyModel, r: OuterRecipe): GarmentMesh {
  const L = model.body.landmarks;
  const hem = { thigh: L.crotchY - 0.1, knee: L.kneeY - 0.03, calf: L.kneeY - 0.18, ankle: L.ankleY + 0.12, hip: L.crotchY }[r.length ?? 'hip'];
  const skirt = { shape: 'skirt' as const, length: 'midi' as const, flare: 0.04 + r.offset, pleats: 0, pleatDepth: 0, tiers: 1, waist: r.hem + 0.5, fabric: r.fabric };
  const reach = levelY(L, r.hem + 0.5) - hem;
  // The opening is about as wide as the jacket's, never less than a hand's width, and keeps that width down the flare.
  return buildSkirt(model, skirt, { hemY: hem, inflate: Math.max(0, r.offset - 0.008), gap: Math.max(0.2, (r.open + 0.04) / 0.2) * Math.min(1, 0.6 + reach) });
}
