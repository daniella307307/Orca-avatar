import { BODY_REGIONS, type BodyRegion } from '../types';
import type { BodyGeometry, BoneRole, Landmarks } from './body';
import { groupOfRole } from './body';

/**
 * The region classifier. Every body-skin triangle gets one BodyRegion from
 * the joints that move its vertices, plus height bands where a single bone
 * spans two regions (hips vs belly vs chest on the trunk, thigh vs knee vs
 * calf on the legs). The garment generator and the renderer's body hiding
 * both use it, so "what a garment covers" and "what is hidden under it" cannot
 * drift apart.
 */

export const NO_REGION = 255;
const REGION_INDEX = new Map(BODY_REGIONS.map((r, i) => [r, i] as const));
export const regionIndex = (r: BodyRegion): number => REGION_INDEX.get(r)!;

const TRUNK: ReadonlySet<BoneRole> = new Set<BoneRole>(['hips', 'spine', 'chest', 'upperChest']);
/** Half the height of the knee band, in metres. */
const KNEE_BAND = 0.055;
/** Trunk skin above this fraction between the armpit and the shoulder is the yoke: the "shoulders" region. */
const YOKE_AT = 0.5;

/** The region a vertex belongs to for one bone influence, or null for parts that are never hidden (the head). */
export function regionFor(role: BoneRole, y: number, L: Landmarks): BodyRegion | null {
  if (TRUNK.has(role)) {
    if (y < L.waistY) return 'hips';
    if (y < L.underBustY) return 'belly';
    if (y < L.armpitY + (L.shoulderY - L.armpitY) * YOKE_AT) return 'chest';
    return 'shoulders';
  }
  switch (role) {
    case 'neck':
      return 'neck';
    case 'leftShoulder':
    case 'rightShoulder':
      return 'shoulders';
    case 'leftUpperArm':
    case 'rightUpperArm':
      return 'upper-arms';
    case 'leftLowerArm':
    case 'rightLowerArm':
      return 'forearms';
    case 'leftUpperLeg':
    case 'rightUpperLeg':
    case 'leftLowerLeg':
    case 'rightLowerLeg':
      if (Math.abs(y - L.kneeY) < KNEE_BAND) return 'knees';
      return groupOfRole(role) === 'leg' && role.endsWith('UpperLeg') ? 'thighs' : 'calves';
    default:
      break;
  }
  const group = groupOfRole(role);
  if (group === 'hand') return 'hands';
  if (group === 'foot') return 'feet';
  return null;
}

/** Skin weight of vertex `v` by region, accumulated into `out` (length BODY_REGIONS.length). */
function vertexRegionWeights(g: BodyGeometry, L: Landmarks, v: number, out: Float64Array): void {
  const y = g.position[v * 3 + 1]!;
  for (let k = 0; k < 4; k++) {
    const w = g.skinWeight[v * 4 + k]!;
    if (w <= 0) continue;
    const region = regionFor(g.bones[g.skinIndex[v * 4 + k]!]!.role, y, L);
    if (region) out[regionIndex(region)]! += w;
  }
}

/** One region index per triangle (NO_REGION when no vertex belongs to a hideable region). */
export function classifyTriangles(g: BodyGeometry, L: Landmarks): Uint8Array {
  const vertexCount = g.position.length / 3;
  const perVertex = new Float64Array(vertexCount * BODY_REGIONS.length);
  const scratch = new Float64Array(BODY_REGIONS.length);
  for (let v = 0; v < vertexCount; v++) {
    scratch.fill(0);
    vertexRegionWeights(g, L, v, scratch);
    perVertex.set(scratch, v * BODY_REGIONS.length);
  }
  const triangles = g.index.length / 3;
  const out = new Uint8Array(triangles);
  const sum = new Float64Array(BODY_REGIONS.length);
  for (let t = 0; t < triangles; t++) {
    sum.fill(0);
    for (let c = 0; c < 3; c++) {
      const base = g.index[t * 3 + c]! * BODY_REGIONS.length;
      for (let r = 0; r < BODY_REGIONS.length; r++) sum[r]! += perVertex[base + r]!;
    }
    let best = NO_REGION;
    let bestW = 0;
    for (let r = 0; r < BODY_REGIONS.length; r++) {
      if (sum[r]! > bestW) {
        bestW = sum[r]!;
        best = r;
      }
    }
    out[t] = best;
  }
  return out;
}

/** Triangle indices belonging to any of `regions`. */
export function trianglesIn(classes: Uint8Array, regions: ReadonlySet<BodyRegion>): number[] {
  const wanted = new Set([...regions].map(regionIndex));
  const out: number[] = [];
  for (let t = 0; t < classes.length; t++) if (wanted.has(classes[t]!)) out.push(t);
  return out;
}
