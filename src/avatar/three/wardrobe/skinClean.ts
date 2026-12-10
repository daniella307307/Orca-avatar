import type { VRM } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { materialsOf } from './bodyFromVrm';

/** The stand-in's body skin material (a VRoid layout: one 1024-wide map shared by every VRoid body). */
const BODY_SKIN = /Body_\d+_SKIN/;

type Rgb = readonly [number, number, number];

/** Rectangle in 1024-space texture pixels. */
interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Left and right leg columns of the VRoid body map, below the thigh seam. */
const LEG_COLUMNS: readonly Box[] = [
  { x0: 0, y0: 650, x1: 246, y1: 1024 },
  { x0: 778, y0: 650, x1: 1024, y1: 1024 },
];
/** Strip above the leg columns whose colour continues the bare thigh. */
const THIGH_SAMPLE_Y = [575, 640] as const;
/** Underwear and its side ties: the blue-white parts are replaced by the skin round them. */
const UNDERWEAR: readonly Box[] = [
  { x0: 245, y0: 476, x1: 780, y1: 612 },
  { x0: 0, y0: 498, x1: 60, y1: 545 },
  { x0: 190, y0: 498, x1: 246, y1: 545 },
  { x0: 778, y0: 498, x1: 836, y1: 545 },
  { x0: 964, y0: 498, x1: 1024, y1: 545 },
];
const NECK: Box = { x0: 245, y0: 0, x1: 780, y1: 218 };
const FRILL_DOTS: readonly Box[] = [
  { x0: 300, y0: 0, x1: 440, y1: 120 },
  { x0: 590, y0: 0, x1: 730, y1: 120 },
];

const SALMON: Rgb = [250, 190, 170];

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Paints the decorations of the stock VRoid body map out of its pixels: the
 * stocking-white thigh-highs with their gold crosses and scalloped lace tops,
 * the underwear, the pink beads of the shoulder frill and the salmon backdrop
 * around it (which shows as a dark jagged frill under a strapless top).
 *
 * Operates in place on RGBA bytes of a square map and returns false, leaving
 * the data alone, when the map is not recognisably that texture.
 */
export function cleanSkinPixels(data: Uint8ClampedArray, size: number): boolean {
  const s = size / 1024;
  const at = (x: number, y: number): number => (Math.min(size - 1, Math.max(0, Math.round(y * s))) * size + Math.min(size - 1, Math.max(0, Math.round(x * s)))) * 4;
  const px = (x: number, y: number): Rgb => {
    const i = at(x, y);
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
  // The stocking region is near-white and unsaturated; anything else is not the map this knows.
  const probe = px(110, 880);
  if (Math.min(...probe) < 225 || Math.max(...probe) - Math.min(...probe) > 28) return false;

  const set = (x: number, y: number, c: Rgb, w = 1): void => {
    const i = at(x, y);
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(data[i + k]! * (1 - w) + c[k]! * w);
  };
  const eachPixel = (box: Box, fn: (x: number, y: number) => void): void => {
    for (let y = Math.floor(box.y0 * s); y < Math.ceil(box.y1 * s); y++) for (let x = Math.floor(box.x0 * s); x < Math.ceil(box.x1 * s); x++) fn(x / s, y / s);
  };

  // Thigh-highs: continue each column's bare-thigh colour down the whole leg.
  for (const col of LEG_COLUMNS) {
    const strip: Rgb[] = [];
    for (let x = col.x0; x < col.x1; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let y = THIGH_SAMPLE_Y[0]; y < THIGH_SAMPLE_Y[1]; y += 4) {
        const c = px(x, y);
        r += c[0];
        g += c[1];
        b += c[2];
        n++;
      }
      strip.push([r / n, g / n, b / n]);
    }
    const smoothed = strip.map((_, i) => {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let k = -12; k <= 12; k++) {
        const c = strip[Math.min(strip.length - 1, Math.max(0, i + k))]!;
        r += c[0];
        g += c[1];
        b += c[2];
        n++;
      }
      return [r / n, g / n, b / n] as const;
    });
    eachPixel(col, (x, y) => {
      const c = smoothed[Math.min(smoothed.length - 1, Math.max(0, Math.floor(x - col.x0)))]!;
      const dark = 1 - 0.035 * smooth(700, 1024, y);
      set(x, y, [c[0] * dark, c[1] * dark, c[2] * dark], smooth(648, 662, y));
    });
  }

  // Underwear: blue-white pixels become the colour of the skin around them.
  for (const box of UNDERWEAR) {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    eachPixel(box, (x, y) => {
      const c = px(x, y);
      if (c[0] - c[2] > 35) {
        r += c[0];
        g += c[1];
        b += c[2];
        n++;
      }
    });
    const skin: Rgb = n > 0 ? [r / n, g / n, b / n] : [252, 215, 195];
    eachPixel(box, (x, y) => {
      const c = px(x, y);
      const w = 1 - smooth(10, 40, c[0] - c[2]);
      if (w > 0) set(x, y, skin, w);
    });
  }

  // Shoulder frill: beads fade into the backdrop, and the backdrop into the cream of the chest.
  for (const box of FRILL_DOTS)
    eachPixel(box, (x, y) => {
      const c = px(x, y);
      const bead = smooth(18, 45, SALMON[1] - c[1]) * smooth(215, 235, c[0]);
      if (bead > 0) set(x, y, SALMON, bead);
    });
  const cream = px(512, 300);
  eachPixel(NECK, (x, y) => {
    const c = px(x, y);
    const d = Math.hypot(c[0] - SALMON[0], c[1] - SALMON[1], c[2] - SALMON[2]);
    const w = 1 - smooth(12, 34, d);
    if (w > 0) set(x, y, cream, w);
  });
  return true;
}

/**
 * Replaces the body skin map of the model with a cleaned copy. The source image
 * is left alone and the canvas texture is owned by the caller's lifetime (the
 * rig disposes it). Returns the textures it created.
 */
export function cleanSkinTexture(vrm: VRM): THREE.CanvasTexture[] {
  const made: THREE.CanvasTexture[] = [];
  const done = new Map<THREE.Texture, THREE.CanvasTexture | null>();
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of materialsOf(mesh)) {
      const mt = m as THREE.Material & { map?: THREE.Texture | null; shadeMultiplyTexture?: THREE.Texture | null; isOutline?: boolean };
      if (mt.isOutline || !BODY_SKIN.test(m.name) || !mt.map) continue;
      for (const key of ['map', 'shadeMultiplyTexture'] as const) {
        const originals = (m.userData.museSkin ??= {}) as Record<string, THREE.Texture>;
        const source = originals[key] ?? mt[key];
        if (!source) continue;
        originals[key] = source;
        if (!done.has(source)) done.set(source, cleanedCopy(source));
        const clean = done.get(source);
        if (clean) mt[key] = clean;
      }
      m.needsUpdate = true;
    }
  });
  for (const t of done.values()) if (t) made.push(t);
  return made;
}

function cleanedCopy(source: THREE.Texture): THREE.CanvasTexture | null {
  const image = source.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image || typeof document === 'undefined' || image.width !== image.height || image.width < 256) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = image.width;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const ok = cleanSkinPixels(pixels.data, canvas.width);
  if (!ok) return null;
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = source.flipY;
  texture.colorSpace = source.colorSpace;
  texture.anisotropy = source.anisotropy;
  texture.wrapS = source.wrapS;
  texture.wrapT = source.wrapT;
  return texture;
}

/** Puts the stock textures back on the body skin materials. */
export function restoreSkinTexture(vrm: VRM): void {
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of materialsOf(mesh)) {
      const originals = m.userData.museSkin as Record<string, THREE.Texture> | undefined;
      if (!originals) continue;
      Object.assign(m, originals);
      m.needsUpdate = true;
    }
  });
}
