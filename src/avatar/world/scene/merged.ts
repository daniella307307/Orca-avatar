import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cached } from '../../three/geometry';

/** One transform-baked piece of a compound shape. */
interface Part {
  readonly geometry: THREE.BufferGeometry;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
}

/**
 * Bakes several primitives into one geometry, so a compound prop (a shoe, a
 * stack of towels) costs one draw call, in the main pass and again in every
 * shadow and reflection pass.
 */
export function mergedShape(key: string, parts: readonly Part[]): THREE.BufferGeometry {
  return cached(`merged:${key}`, () => {
    const baked = parts.map(({ geometry, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] }) => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      g.deleteAttribute('uv'); // plain-coloured props: keeps attribute sets identical across parts
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale)));
      return g;
    });
    const merged = mergeGeometries(baked);
    baked.forEach((g) => g.dispose());
    return merged;
  });
}

/** A theatre-curtain panel: a vertical sheet with sinusoidal pleats, hanging from y=0 down to -height. */
export const curtainGeometry = (width: number, height: number, pleats: number) =>
  cached(`curtain:${width}:${height}:${pleats}`, () => {
    const g = new THREE.PlaneGeometry(width, height, pleats * 8, 12);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const sag = 1 + (y / height) * 0.0; // folds stay constant; the hem flares slightly below
      p.setZ(i, Math.sin((x / width) * Math.PI * 2 * pleats) * 0.07 * sag + (y < -height * 0.4 ? 0.02 * Math.sin(x * 9) : 0));
    }
    g.translate(0, -height / 2, 0);
    g.computeVertexNormals();
    return g;
  });
