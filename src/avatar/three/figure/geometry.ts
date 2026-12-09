import * as THREE from 'three';

/**
 * Geometry is cached by key and shared across every avatar instance, so the
 * floating companion, mirror and world all reuse the same GPU buffers.
 */
const cache = new Map<string, THREE.BufferGeometry>();

export function cached<T extends THREE.BufferGeometry>(key: string, build: () => T): T {
  let geometry = cache.get(key);
  if (!geometry) {
    geometry = build();
    cache.set(key, geometry);
  }
  return geometry as T;
}

/** Profile as [radius, y] pairs. Any order; sorted bottom to top. */
export type Profile = readonly (readonly [number, number])[];

export function lathe(key: string, profile: Profile, segments: number, depth = 1): THREE.BufferGeometry {
  return cached(`lathe:${key}:${segments}:${depth}`, () => {
    const points = [...profile].sort((a, b) => a[1] - b[1]).map(([r, y]) => new THREE.Vector2(r, y));
    const curve = new THREE.SplineCurve(points);
    const smooth = curve.getPoints(Math.max(points.length * 4, 12));
    const g = new THREE.LatheGeometry(smooth, segments);
    g.scale(1, 1, depth);
    g.computeVertexNormals();
    return g;
  });
}

export const sphere = (segments: number) => cached(`sphere:${segments}`, () => new THREE.SphereGeometry(1, segments, Math.round(segments * 0.75)));

export const capsule = (radius: number, length: number, segments: number) =>
  cached(`capsule:${radius}:${length}:${segments}`, () => new THREE.CapsuleGeometry(radius, length, 6, Math.max(8, segments / 2)));

export const torus = (radius: number, tube: number, segments: number) =>
  cached(`torus:${radius}:${tube}:${segments}`, () => new THREE.TorusGeometry(radius, tube, 8, segments * 2));

export const box = (w: number, h: number, d: number) => cached(`box:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));

export const cylinder = (top: number, bottom: number, height: number, segments: number) =>
  cached(`cyl:${top}:${bottom}:${height}:${segments}`, () => new THREE.CylinderGeometry(top, bottom, height, segments));

export const star = () =>
  cached('star', () => {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 1 : 0.42;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    return new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false }).center();
  });

/** Partial sphere shell, used for hair caps that leave the face open. */
export const shell = (segments: number, phiStart: number, phiLength: number, thetaLength: number) =>
  cached(`shell:${segments}:${phiStart}:${phiLength}:${thetaLength}`, () => new THREE.SphereGeometry(1, segments, segments, phiStart, phiLength, 0, thetaLength));

/** Long wavy curtain of hair: an open, tapered cylinder wrapping the back and sides, with ripples. */
export const hairCurtain = (segments: number, length: number, width: number) =>
  cached(`curtain:${segments}:${length}:${width}`, () => {
    const g = new THREE.CylinderGeometry(0.108, width, length, segments, 12, true, Math.PI / 2 - 0.2, Math.PI + 0.4);
    const p = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const along = (length / 2 - v.y) / length;
      const angle = Math.atan2(v.x, v.z);
      const ripple = 1 + 0.07 * along * Math.sin(angle * 7 + v.y * 22);
      p.setXYZ(i, v.x * ripple, v.y, v.z * ripple);
    }
    g.computeVertexNormals();
    return g;
  });

const textureCache = new Map<string, THREE.Texture>();

/** Soft radial texture for the ground shadow. */
export const shadowTexture = () => {
  const key = 'shadow-tex';
  const existing = textureCache.get(key);
  if (existing) return existing;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  textureCache.set(key, texture);
  return texture;
};
