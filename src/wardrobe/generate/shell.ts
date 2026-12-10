import { groupWeight } from './body';
import { addRim, clipByField, levelY, offsetAlongNormals, relaxOutward, smoothBoundary, smoothstep, vertexCount, type GarmentMesh } from './mesh';
import { bodySurface, type BodyModel } from './model';
import type { BodyRegion } from '../types';
import type { Landmarks } from './body';
import type { LegLength, Neckline, Shoulders, Sleeve } from './recipe';

/** What a fitted shell needs. Shell recipes map straight onto this; outer layers reuse it with their own values. */
export interface ShellSpec {
  readonly regions: readonly BodyRegion[];
  readonly offset: number;
  readonly looseness: number;
  readonly neckline: Neckline;
  readonly shoulders: Shoulders;
  readonly sleeve: Sleeve;
  readonly sleeveFlare: number;
  readonly legLength: LegLength;
  readonly legCut: number;
  /** Extra offset at the leg hem in metres, growing from the knee down (flares, wide legs). */
  readonly legFlare: number;
  readonly hem: number;
  readonly top: number;
  /** Width of an opening down the front in metres (jackets, cardigans); 0 for closed. */
  readonly open?: number;
  /** Thickness of the rolled edge, in metres. */
  readonly rim: number;
  /** 0..1: how far cloth bridges concavities (under-bust, cleavage, gluteal cleft); 0 is shrink-wrapped. Default 0. */
  readonly drape?: number;
  /** Metres the bottom corners of an open front rise toward the opening: a rounded, cutaway hem. Default 0. */
  readonly cutaway?: number;
  /** Metres of extra stand-off over the shoulders, for a structured, padded line. Default 0. */
  readonly shoulderPad?: number;
}

/** Where each sleeve ends, as a fraction along the arm from the shoulder joint to the wrist: [elbow at ~0.5]. */
function sleeveLimitX(L: { shoulderX: number; elbowX: number; wristX: number }, sleeve: Sleeve): number {
  switch (sleeve) {
    case 'none':
      return L.shoulderX + 0.004;
    case 'cap':
      return L.shoulderX + 0.05;
    case 'short':
      return L.shoulderX + (L.elbowX - L.shoulderX) * 0.55;
    case 'elbow':
      return L.elbowX + 0.01;
    case 'long':
      return L.wristX - 0.03;
  }
}

/** Levels at which each leg length ends (see `Level`). */
const LEG_LEVEL: Record<Exclude<LegLength, 'none'>, number> = { brief: 3.02, shorts: 2.76, knee: 2.05, capri: 1.5, full: 0.82 };

const TORSO: readonly BodyRegion[] = ['hips', 'belly', 'chest', 'shoulders'];

/**
 * A cut line that falls on (or near) the edge of a torso region would follow
 * that region's ragged triangle boundary. Pull in the neighbouring region so
 * the cut always lands inside triangles that are then clipped exactly.
 */
function growTorsoRegions(regions: Set<BodyRegion>, L: Landmarks, hemY: number, topY: number): void {
  const yoke = L.armpitY + (L.shoulderY - L.armpitY) * 0.5;
  const bounds = [-Infinity, L.waistY, L.underBustY, yoke, Infinity];
  const present = TORSO.map((r, i) => (regions.has(r) ? i : -1)).filter((i) => i >= 0);
  if (present.length === 0) return;
  const lo = Math.min(...present), hi = Math.max(...present);
  if (lo > 0 && hemY < bounds[lo]! + 0.03) regions.add(TORSO[lo - 1]!);
  if (hi < TORSO.length - 1 && topY > bounds[hi + 1]! - 0.03) regions.add(TORSO[hi + 1]!);
}

/** Half-width of the shoulder strap band beyond the neckline edge. */
const STRAP = 0.032;
const BIG = 0.5;

/**
 * The fitted shell: the welded body surface for `regions`, trimmed exactly along
 * hem, sleeve, leg, neckline and waistband cut lines, then pushed outward and
 * given a rolled edge. Skin weights are copied from the body.
 */
export function buildShell(model: BodyModel, spec: ShellSpec): GarmentMesh {
  const core = buildShellCore(model, spec);
  return vertexCount(core) > 0 && spec.rim > 0 ? addRim(core, spec.rim) : core;
}

/** The fitted, draped and edge-smoothed shell before its rolled edge is added. Trim pieces that sit on the cloth (lapels) are cut from this. */
export function buildShellCore(model: BodyModel, spec: ShellSpec): GarmentMesh {
  const { body } = model;
  const L = body.landmarks;
  const regions = new Set(spec.regions);
  // Cut lines trim the edges exactly, so the region set only has to reach past them.
  if (regions.has('upper-arms') && spec.sleeve !== 'none' && spec.sleeve !== 'cap') regions.add('forearms');
  if (spec.legLength !== 'none' && regions.has('thighs') && spec.legLength !== 'brief' && spec.legLength !== 'shorts') for (const r of ['knees', 'calves', 'feet'] as const) regions.add(r);
  const hemY = levelY(L, spec.hem);
  const topY = levelY(L, spec.top);
  const legY = spec.legLength === 'none' ? null : levelY(L, LEG_LEVEL[spec.legLength]);
  growTorsoRegions(regions, L, legY === null ? hemY : -Infinity, topY);
  const surface = bodySurface(model, regions);
  const n = vertexCount(surface);
  const bones = body.bones;
  const skin = { skinIndex: surface.skinIndex, skinWeight: surface.skinWeight, bones };

  const xLim = sleeveLimitX(L, spec.sleeve);
  const withNeck = regions.has('neck');
  const zc = bones.find((b) => b.role === 'spine')?.position[2] ?? 0;
  const nl = spec.neckline;

  const field = new Float32Array(n);
  const armW = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const x = Math.abs(surface.position[v * 3]!);
    const y = surface.position[v * 3 + 1]!;
    const z = (surface.position[v * 3 + 2]! - zc) * L.front;
    const arm = groupWeight(skin, v, 'arm') + groupWeight(skin, v, 'hand');
    const leg = groupWeight(skin, v, 'leg') + groupWeight(skin, v, 'foot');
    armW[v] = arm;
    const isArm = smoothstep(0.25, 0.75, arm);
    const isLeg = smoothstep(0.3, 0.8, leg);

    let f = BIG;
    // Sleeve: arm-weighted skin ends at a plane across the arm.
    f = Math.min(f, xLim - x + 0.3 * (1 - isArm));
    // Hem, unless the legs end the garment.
    if (legY === null) f = Math.min(f, y - hemY);
    else f = Math.min(f, y - (legY + spec.legCut * smoothstep(0.04, 0.2, x)) + 0.5 * (1 - isLeg));
    f = Math.min(f, topY - y);

    // Neckline: a scoop that dips deeper at the front, with straps or a strapless edge as asked.
    const frontness = smoothstep(-0.03, 0.03, z);
    const depth = nl.backDepth + (nl.depth - nl.backDepth) * frontness;
    const neckZone = smoothstep(L.armpitY, L.neckBaseY - 0.05, y);
    const scoop = x < nl.width ? depth * Math.sqrt(1 - (x / nl.width) ** 2) : 0;
    const edge = L.neckBaseY - (withNeck ? -0.06 : 0.004) - scoop;
    f = Math.min(f, edge - y + 0.5 * (1 - neckZone));
    if (spec.shoulders === 'straps') {
      const yoke = smoothstep(L.armpitY, L.armpitY + 0.04, y);
      f = Math.min(f, Math.min(x - nl.width, nl.width + STRAP - x) + 0.3 * (1 - yoke) + 0.3 * isArm * (1 - yoke));
    } else if (spec.shoulders === 'strapless') {
      f = Math.min(f, L.armpitY - 0.012 - depth * 0.6 - y);
    }
    if (spec.open) {
      const front = smoothstep(-0.01, 0.03, z);
      f = Math.min(f, x - spec.open / 2 + 0.5 * (1 - front));
      if (spec.cutaway && legY === null) f = Math.min(f, y - hemY - spec.cutaway * (1 - smoothstep(spec.open / 2, spec.open / 2 + 0.12, x)) * front);
    }
    field[v] = f;
  }

  const clipped = clipByField(surface, field);
  const cn = vertexCount(clipped);
  const cskin = { skinIndex: clipped.skinIndex, skinWeight: clipped.skinWeight, bones };
  // Bell-bottoms are snug to the knee and flare below it; loose wide legs hang straight from the hip, so their flare builds all the way down.
  const wide = Math.min(1, spec.looseness / 0.3);
  const flareFrom = L.kneeY + 0.1 + (L.crotchY - 0.12 - (L.kneeY + 0.1)) * wide;
  const flareRamp = (y: number): number => {
    const t = Math.min(1, Math.max(0, (y - flareFrom) / (legY! - flareFrom)));
    return (1 - wide) * (t * t * (3 - 2 * t)) ** 1.5 + wide * t;
  };
  const fitted = offsetAlongNormals(clipped, (v) => {
    const x = Math.abs(clipped.position[v * 3]!);
    const arm = groupWeight(cskin, v, 'arm') + groupWeight(cskin, v, 'hand');
    const flare = spec.sleeveFlare * smoothstep(L.shoulderX, Math.max(xLim, L.shoulderX + 0.05), x) ** 2 * smoothstep(0.3, 0.8, arm);
    const y = clipped.position[v * 3 + 1]!;
    const legFlare = legY === null ? 0 : spec.legFlare * flareRamp(y) * smoothstep(0.3, 0.8, groupWeight(cskin, v, 'leg'));
    const pad = spec.shoulderPad ? spec.shoulderPad * smoothstep(L.armpitY - 0.02, L.shoulderY, y) * (1 - smoothstep(L.shoulderX, L.shoulderX + 0.09, x)) : 0;
    return spec.offset + spec.looseness * 0.03 + flare + legFlare + pad;
  });
  const drape = spec.drape ?? 0;
  // Looser cloth stands further off the body, so it can also bridge wider gaps with more passes.
  const standoff = (spec.offset + spec.looseness * 0.03) / 0.03;
  const looseness = Math.min(1, standoff);
  // Narrow creases first (a few passes along the surface), then, for loose cloth, one wide pass that spans a whole bust.
  // The wide pass starts from the first, so a loose layer is never inside a snug one cut from the same body.
  let draped = fitted;
  if (drape > 0) {
    draped = relaxOutward(draped, Math.round((looseness > 0.3 ? 60 : 110) * drape), 0.045);
    // The wide pass bridges a bust or a seat; on legs it would fill every calf and shin into a bell, so legs get the narrow pass and their flare.
    if (looseness > 0.3 && legY === null) draped = relaxOutward(draped, Math.round(14 * drape), 0.05 + 0.05 * looseness + 0.03 * Math.max(0, standoff - 1), 0.7, 0.05 + 0.03 * looseness + 0.02 * Math.max(0, standoff - 1), 2.2);
  }
  return cn > 0 ? smoothBoundary(draped, 10) : draped;
}
