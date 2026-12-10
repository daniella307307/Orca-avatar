import { clipByField, smoothstep, vertexCount, type GarmentMesh } from './mesh';
import type { BodyModel, GarmentPart } from './model';
import type { Heel, Shaft, ShoeRecipe } from './recipe';
import { buildShell } from './shell';

const SHAFT_LEVEL: Record<Shaft, number> = { none: 1.0, ankle: 1.28, calf: 1.75, knee: 2.0 };
/** How strongly the sole under the heel is pinched toward a pillar, per heel type. */
const PINCH: Record<Heel, number> = { flat: 0, block: 0.5, stiletto: 0.9, platform: 0, sneaker: 0, wedge: 0 };
/** Pillar radius as a fraction of the foot's heel width. */
const PILLAR: Record<Heel, number> = { flat: 1, block: 0.62, stiletto: 0.27, platform: 1, sneaker: 1, wedge: 1 };
/** Height above the foot's underside that is stretched down to make the sole, in metres. */
const WARP_BAND = 0.03;
const BINS = 32;
/** Extra drop per metre toward the toe: her idle pose also pitches the toes up, measured on the stand-in. */
const TOE_TILT = 0.35;

/**
 * Footwear is the foot's own skin, offset into an upper and stretched down to
 * the floor to make the sole. The stand-in's feet are modelled in her platform
 * heels (toes about 4 cm up, heel about 14 cm up), so every shoe fills that
 * gap: heel types differ by how the sole under the heel narrows, and a flat or
 * sneaker is a filled wedge, because the foot itself cannot be re-posed. Skin
 * weights are the foot's, so it follows every step.
 */
export function buildShoe(model: BodyModel, r: ShoeRecipe): GarmentPart[] {
  const L = model.body.landmarks;
  const base = buildShell(model, {
    regions: ['feet', 'calves'],
    offset: 0.006,
    looseness: r.shaft === 'none' || r.shaft === 'ankle' ? 0 : 0.1,
    neckline: { depth: 0, backDepth: 0, width: 0.05 },
    shoulders: 'full',
    sleeve: 'long',
    sleeveFlare: 0,
    legLength: 'none',
    legCut: 0,
    legFlare: 0,
    hem: 0,
    top: SHAFT_LEVEL[r.shaft],
    rim: 0.003,
  });
  const n = vertexCount(base);
  const zOf = (v: number) => base.position[v * 3 + 2]! * L.front; // grows toward the toe
  const yOf = (v: number) => base.position[v * 3 + 1]!;

  // The foot's underside height along its length, from per-bin minima.
  let zLo = Infinity, zHi = -Infinity;
  for (let v = 0; v < n; v++) {
    if (yOf(v) > L.ankleY + 0.03) continue;
    zLo = Math.min(zLo, zOf(v));
    zHi = Math.max(zHi, zOf(v));
  }
  const bottom = new Float64Array(BINS).fill(Infinity);
  const binOf = (z: number) => Math.min(BINS - 1, Math.max(0, Math.floor(((z - zLo) / (zHi - zLo || 1)) * BINS)));
  for (let v = 0; v < n; v++) if (yOf(v) <= L.ankleY + 0.03) bottom[binOf(zOf(v))] = Math.min(bottom[binOf(zOf(v))]!, yOf(v));
  for (let b = 0; b < BINS; b++) if (!Number.isFinite(bottom[b]!)) bottom[b] = bottom[b - 1] ?? bottom.find(Number.isFinite) ?? L.floorY;
  const bottomAt = (z: number) => bottom[binOf(z)]!;

  // Pillar centre of each foot: the mean x of the heel half of its low vertices.
  const heelCentre = new Map<number, { x: number; z: number }>();
  for (const side of [-1, 1]) {
    let sx = 0, sz = 0, count = 0;
    for (let v = 0; v < n; v++) {
      if (Math.sign(base.position[v * 3]!) !== side || yOf(v) > L.ankleY || zOf(v) > zLo + (zHi - zLo) * 0.22) continue;
      sx += base.position[v * 3]!;
      sz += base.position[v * 3 + 2]!;
      count++;
    }
    if (count) heelCentre.set(side, { x: sx / count, z: sz / count });
  }

  // The animated pose tips her foot flat, so in the pose the skin's underside hovers
  // a constant `gap` above the floor (the toe's height in bind). The sole follows the
  // bind-pose slope of the underside and drops by that same gap.
  const gap = Math.max(0, Math.min(...bottom) - L.floorY);
  const soleBottomAt = (z: number) => bottomAt(z) - gap - TOE_TILT * Math.max(0, z - zLo);

  const pinch = PINCH[r.heel];
  const warped = Float32Array.from(base.position);
  for (let v = 0; v < n; v++) {
    const y = yOf(v);
    const k = (gap + WARP_BAND) / WARP_BAND;
    const below = y - bottomAt(zOf(v));
    if (below < WARP_BAND) {
      warped[v * 3 + 1] = soleBottomAt(zOf(v)) + Math.max(0, below) * k;
      if (pinch > 0) {
        const side = Math.sign(base.position[v * 3]!) || 1;
        const c = heelCentre.get(side);
        const along = (zOf(v) - zLo) / (zHi - zLo || 1);
        if (c) {
          const lift = smoothstep(WARP_BAND, 0, below); // 1 at the underside, 0 at the top of the stretched band
          const w = pinch * (1 - smoothstep(0.12, 0.4, along)) * lift;
          const keep = PILLAR[r.heel];
          warped[v * 3] = base.position[v * 3]! + (c.x + (base.position[v * 3]! - c.x) * keep - base.position[v * 3]!) * w;
          warped[v * 3 + 2] = base.position[v * 3 + 2]! + (c.z + (base.position[v * 3 + 2]! - c.z) * keep - base.position[v * 3 + 2]!) * w;
        }
      }
    }
  }
  const shaped: GarmentMesh = { ...base, position: warped };

  const soleLift = r.sole + (r.heel === 'platform' || r.heel === 'sneaker' ? 0.012 : 0.004);
  const soleTopAt = (v: number) => soleBottomAt(zOf(v)) + soleLift;
  const upper = clipByField(shaped, Float32Array.from({ length: n }, (_, v) => shaped.position[v * 3 + 1]! - soleTopAt(v)));
  const sole = clipByField(shaped, Float32Array.from({ length: n }, (_, v) => soleTopAt(v) - shaped.position[v * 3 + 1]!));
  const parts: GarmentPart[] = [{ mesh: upper, tone: 'primary', fabric: r.fabric, outline: true }];
  if (vertexCount(sole) > 0) parts.push({ mesh: sole, tone: 'secondary', fabric: { pattern: 'solid' }, outline: true });
  return parts;
}
