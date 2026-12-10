import * as THREE from 'three';
import { BODY_REGIONS, type BodyRegion } from '../../../wardrobe/types';
import { regionIndex } from '../../../wardrobe/generate/regions';
import type { GarmentMesh } from '../../../wardrobe/generate/mesh';
import type { LoadedBody } from './bodyFromVrm';

interface Primitive {
  readonly geometry: THREE.BufferGeometry;
  readonly original: THREE.BufferAttribute;
  /** One region index per triangle of this primitive. */
  readonly classes: Uint8Array;
  /** Where this primitive's triangles start in the body model's triangle list. */
  readonly offset: number;
}

/** Garments whose surface decides which hidden-region triangles are really covered. */
export interface Cover {
  readonly key: string;
  readonly meshes: readonly GarmentMesh[];
}

/** Mean edge length of a sample of the mesh's triangles, in metres. */
function edgeLength(m: GarmentMesh): number {
  const step = Math.max(1, Math.floor(m.index.length / 3 / 400));
  let sum = 0;
  let n = 0;
  for (let t = 0; t < m.index.length / 3; t += step)
    for (let k = 0; k < 3; k++) {
      const a = m.index[t * 3 + k]! * 3;
      const b = m.index[t * 3 + ((k + 1) % 3)]! * 3;
      sum += Math.hypot(m.position[a]! - m.position[b]!, m.position[a + 1]! - m.position[b + 1]!, m.position[a + 2]! - m.position[b + 2]!);
      n++;
    }
  return n ? sum / n : 0.02;
}

/** Spatial hash of every garment vertex, answering "is there cloth within r of this point". */
function coverageOf(meshes: readonly GarmentMesh[]): (x: number, y: number, z: number) => boolean {
  const cell = new Map<string, number[]>();
  const radii: number[] = [];
  const size = 0.05;
  const key = (i: number, j: number, k: number): string => `${i},${j},${k}`;
  meshes.forEach((m, mi) => {
    radii.push(Math.min(0.05, Math.max(0.008, 0.6 * edgeLength(m))));
    for (let v = 0; v < m.position.length / 3; v++) {
      const k = key(Math.floor(m.position[v * 3]! / size), Math.floor(m.position[v * 3 + 1]! / size), Math.floor(m.position[v * 3 + 2]! / size));
      const list = cell.get(k) ?? [];
      list.push(mi, v);
      cell.set(k, list);
    }
  });
  return (x, y, z) => {
    const ci = Math.floor(x / size);
    const cj = Math.floor(y / size);
    const ck = Math.floor(z / size);
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++)
        for (let k = ck - 1; k <= ck + 1; k++) {
          const list = cell.get(key(i, j, k));
          if (!list) continue;
          for (let q = 0; q < list.length; q += 2) {
            const m = meshes[list[q]!]!;
            const v = list[q + 1]! * 3;
            const r = radii[list[q]!]!;
            if (Math.abs(m.position[v]! - x) < r && Math.abs(m.position[v + 1]! - y) < r && Math.abs(m.position[v + 2]! - z) < r) return true;
          }
        }
    return false;
  };
}

/**
 * Hides body skin under worn clothes. The index buffer of each body-skin
 * primitive is rebuilt without the triangles of hidden regions, using the same
 * classification the garment generator used to cut the garment.
 */
export class BodyMask {
  private readonly prims: Primitive[];
  private current = '';
  private readonly body: LoadedBody['model']['body'];

  constructor(loaded: LoadedBody) {
    const { classes } = loaded.model;
    this.body = loaded.model.body;
    this.prims = loaded.skin.map((p) => {
      const original = p.mesh.geometry.index!;
      return { geometry: p.mesh.geometry, original, classes: classes.subarray(p.triangleOffset, p.triangleOffset + original.count / 3), offset: p.triangleOffset };
    });
  }

  /**
   * Hides the skin of `hidden` regions. With `cover`, only the triangles that
   * a worn garment actually lies over go: a strapless top leaves the skin above
   * its edge showing instead of a hole onto whatever is behind the body.
   */
  set(hidden: ReadonlySet<BodyRegion>, cover?: Cover): void {
    const key = BODY_REGIONS.filter((r) => hidden.has(r)).join(',') + (cover ? `|${cover.key}` : '');
    if (key === this.current) return;
    this.current = key;
    const hide = new Set([...hidden].map(regionIndex));
    const covered = cover && cover.meshes.length > 0 ? coverageOf(cover.meshes) : null;
    const { position, index: bodyIndex } = this.body;
    for (const p of this.prims) {
      if (hide.size === 0) {
        this.write(p, p.original);
        continue;
      }
      const src = p.original.array;
      const kept: number[] = [];
      for (let t = 0; t < p.classes.length; t++) {
        if (hide.has(p.classes[t]!) && (!covered || this.fullyCovered(covered, position, bodyIndex, p.offset + t))) continue;
        kept.push(src[t * 3]!, src[t * 3 + 1]!, src[t * 3 + 2]!);
      }
      const Array_ = src.constructor as new (a: number[]) => Uint16Array | Uint32Array;
      this.write(p, new THREE.BufferAttribute(new Array_(kept), 1));
    }
  }

  private fullyCovered(covered: (x: number, y: number, z: number) => boolean, position: Float32Array, index: Uint32Array, t: number): boolean {
    for (let k = 0; k < 3; k++) {
      const v = index[t * 3 + k]! * 3;
      if (!covered(position[v]!, position[v + 1]!, position[v + 2]!)) return false;
    }
    return true;
  }

  private write(p: Primitive, index: THREE.BufferAttribute): void {
    p.geometry.setIndex(index);
    for (const group of p.geometry.groups) {
      group.start = 0;
      group.count = index.count;
    }
  }

  dispose(): void {
    this.set(new Set());
  }
}
