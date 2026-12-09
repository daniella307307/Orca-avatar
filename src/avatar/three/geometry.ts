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

export const sphere = (segments: number) => cached(`sphere:${segments}`, () => new THREE.SphereGeometry(1, segments, Math.round(segments * 0.75)));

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
const textureCache = new Map<string, THREE.Texture>();
