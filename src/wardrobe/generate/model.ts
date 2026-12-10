import type { BodyRegion } from '../types';
import { groupWeight, type BodyData } from './body';
import { classifyTriangles, trianglesIn } from './regions';
import { weldTriangles, type GarmentMesh } from './mesh';
import type { Fabric } from './recipe';

/** The body plus its triangle classification: everything the generators share, computed once per model. */
export interface BodyModel {
  readonly body: BodyData;
  /** One region index per body triangle (see `classifyTriangles`). */
  readonly classes: Uint8Array;
}

export const prepareBody = (body: BodyData): BodyModel => ({ body, classes: classifyTriangles(body, body.landmarks) });

/** The welded body surface for a set of regions, the starting point of every fitted garment. */
export const bodySurface = (model: BodyModel, regions: ReadonlySet<BodyRegion>): GarmentMesh =>
  weldTriangles(model.body, trianglesIn(model.classes, regions));

/** Which of the variant's colours a part is painted with. `trim` is the primary colour a shade deeper, plain: collars, lapels and facings. */
export type Tone = 'primary' | 'secondary' | 'tertiary' | 'dark' | 'trim';

/** One mesh of a garment, with how to colour it. A garment is one or more parts that share a skeleton. */
export interface GarmentPart {
  readonly mesh: GarmentMesh;
  readonly tone: Tone;
  readonly fabric: Fabric;
  /** Painted with a hard toon outline. Soles, trims and thin straps skip it. */
  readonly outline: boolean;
  /** Pattern wrap: 'body' follows the limb each vertex rides on; 'torso' wraps everything round the body's centre line (skirts, whose weights are authored, not skin). */
  readonly wrap?: 'body' | 'torso';
  /** Which variant colour the primary tone starts from (see `ShellRecipe.colorIndex`). */
  readonly colorIndex?: number;
}

/** One horizontal slice of the body: where the trunk and legs are at a height. */
export interface Section {
  readonly cz: number;
  readonly rx: number;
  readonly rz: number;
}

/** The trunk and legs' outline at height `y`, from the vertices within a thin band (arms excluded). */
export function sectionAt(model: BodyModel, y: number): Section {
  const { body } = model;
  const { position } = body;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const band = 0.014;
  for (let i = 0; i < position.length; i += 3) {
    if (Math.abs(position[i + 1]! - y) > band) continue;
    const v = i / 3;
    if (groupWeight(body, v, 'arm') + groupWeight(body, v, 'hand') > 0.4) continue; // arms hang out at shoulder height in the bind pose
    minX = Math.min(minX, position[i]!);
    maxX = Math.max(maxX, position[i]!);
    minZ = Math.min(minZ, position[i + 2]!);
    maxZ = Math.max(maxZ, position[i + 2]!);
  }
  if (!Number.isFinite(minX)) return { cz: 0, rx: 0.15, rz: 0.1 };
  return { cz: (minZ + maxZ) / 2, rx: (maxX - minX) / 2, rz: (maxZ - minZ) / 2 };
}

