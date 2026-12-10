import * as THREE from 'three';
import { quality } from '../../three/Stage';
import { useDisposable } from '../../three/useDisposable';
import type { Palette } from '../palettes';

const canvasTexture = (size: [number, number], draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = size;
  draw(canvas.getContext('2d')!, size[0], size[1]);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

/** Light herringbone-ish planks. Tiles every 2 m. */
export function plankTexture(base: string, alt: string, repeat: [number, number] = [4.6, 5.6]) {
  const texture = canvasTexture([512, 512], (ctx, w, h) => {
    const planks = 8;
    for (let row = 0; row < planks; row++) {
      const offset = (row % 2) * (w / 4);
      for (let i = -1; i < 3; i++) {
        ctx.fillStyle = (row + i) % 3 === 0 ? alt : base;
        ctx.fillRect(i * (w / 2) + offset, row * (h / planks), w / 2, h / planks);
        ctx.strokeStyle = 'rgba(120, 80, 70, 0.14)';
        ctx.lineWidth = 2;
        ctx.strokeRect(i * (w / 2) + offset, row * (h / planks), w / 2, h / planks);
      }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  return texture;
}

/** Vertical colour ramp for skies and backdrops. */
export function gradientTexture(stops: readonly [number, string][]) {
  return canvasTexture([4, 256], (ctx, _w, h) => {
    const g = ctx.createLinearGradient(0, h, 0, 0);
    stops.forEach(([at, color]) => g.addColorStop(at, color));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, h);
  });
}

/** Soft diagonal highlight painted onto cheap (non-reflective) mirrors. */
function mirrorShineTexture(tint: string) {
  return canvasTexture([256, 512], (ctx, w, h) => {
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, w, h);
    const sheen = ctx.createLinearGradient(0, 0, w, h * 0.6);
    sheen.addColorStop(0.25, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.4, 'rgba(255,255,255,0.7)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.05)');
    sheen.addColorStop(0.62, 'rgba(255,255,255,0.45)');
    sheen.addColorStop(0.75, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
  });
}

const rich = quality.tier !== 'low';

/** Velvet and linen: physical sheen where the GPU can afford it. */
export function fabric(color: string): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  return rich
    ? new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.82, sheen: 1, sheenRoughness: 0.45, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.55) })
    : new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 });
}

/** Glossy painted wood and ceramic. */
export function lacquer(color: string, roughness = 0.18): THREE.MeshStandardMaterial {
  return rich
    ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, clearcoat: 1, clearcoatRoughness: roughness })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.45 });
}

export const metal = (color: string) => new THREE.MeshStandardMaterial({ color, metalness: rich ? 0.85 : 0.25, roughness: 0.28 });

export const glow = (color: string, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });

export type WorldMaterials = {
  floor: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  lacquerWhite: THREE.MeshStandardMaterial;
  lacquerPink: THREE.MeshStandardMaterial;
  runway: THREE.MeshStandardMaterial;
  rug: THREE.MeshStandardMaterial;
  /** Palette fabrics: pink, lavender, blue, peach (order follows `Palette.fabric`). */
  velvet0: THREE.MeshStandardMaterial;
  velvet1: THREE.MeshStandardMaterial;
  velvet2: THREE.MeshStandardMaterial;
  velvet3: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  glowWarm: THREE.MeshBasicMaterial;
  glass: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
};

export const velvetOf = (m: WorldMaterials) => [m.velvet0, m.velvet1, m.velvet2, m.velvet3] as const;

/** All shared surfaces for a room, rebuilt only when the palette changes. */
export function useWorldMaterials(p: Palette): WorldMaterials {
  const floorMap = useDisposable(() => plankTexture(p.floor, p.floorAlt), [p]);
  const shineMap = useDisposable(() => mirrorShineTexture('#f4ecff'), []);
  return useDisposable<WorldMaterials>(
    () => ({
      floor: new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.55, metalness: 0 }),
      wall: new THREE.MeshStandardMaterial({ color: p.wall, roughness: 0.95 }),
      trim: new THREE.MeshStandardMaterial({ color: p.wallTrim, roughness: 0.6 }),
      white: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }),
      metal: metal(p.metal),
      lacquerWhite: lacquer('#fffafc'),
      lacquerPink: lacquer(p.accent),
      runway: lacquer('#fff4f9', 0.08),
      rug: fabric(p.rug),
      velvet0: fabric(p.fabric[0]),
      velvet1: fabric(p.fabric[1]),
      velvet2: fabric(p.fabric[2]),
      velvet3: fabric(p.fabric[3]),
      leaf: new THREE.MeshStandardMaterial({ color: '#8fcfa6', roughness: 0.7 }),
      glow: glow(p.glow),
      glowWarm: glow('#fff1d9'),
      glass: new THREE.MeshStandardMaterial({ color: '#eef5ff', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 }),
      mirror: new THREE.MeshStandardMaterial({ map: shineMap, color: '#ffffff', roughness: 0.12, metalness: rich ? 0.6 : 0.15 }),
    }),
    [p, floorMap, shineMap],
  );
}
