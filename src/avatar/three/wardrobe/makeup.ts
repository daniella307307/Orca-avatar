import type { VRM } from '@pixiv/three-vrm';
import * as THREE from 'three';
import type { FaceLayer } from '../../../wardrobe/types';
import { materialsOf } from './bodyFromVrm';
import type { Worn } from './worn';

/** The stand-in's face skin material. VRoid faces share one UV layout, so the areas below hold for any VRoid face. */
const FACE_SKIN = /Face_\d+_SKIN/;

/** One layer to paint: which area, how strong, in what colour. */
export interface PaintLayer extends FaceLayer {
  readonly color: string;
}

/** Face-layer items in the outfit, as paint layers. */
export function paintLayersOf(worn: readonly Worn[]): PaintLayer[] {
  const out: PaintLayer[] = [];
  for (const w of worn) if (w.item.asset.kind === 'face-layer') out.push({ ...w.item.asset.layer, color: w.variant.colors[0] ?? '#d2506e' });
  return out;
}

/**
 * Face-texture coordinates of each makeup area, in pixels of the 1024-wide
 * stand-in face map (a frontal projection: eyes at y 570, mouth at y 770).
 */
const FACE = {
  mouth: { x: 512, y: 771, rx: 58, ry: 13 },
  cheek: [{ x: 300, y: 650 }, { x: 724, y: 650 }],
  eye: [{ x: 350, y: 572 }, { x: 674, y: 572 }],
};

function withAlpha(hex: string, alpha: number): string {
  const c = new THREE.Color(hex).convertLinearToSRGB();
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${alpha})`;
}

function soften(ctx: CanvasRenderingContext2D, color: string, opacity: number, x: number, y: number, rx: number, ry: number, core = 0.45): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * core * 0.2, 0, 0, rx);
  g.addColorStop(0, withAlpha(color, opacity));
  g.addColorStop(core, withAlpha(color, opacity * 0.8));
  g.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Paints the layers onto a canvas that already holds the bare face texture. */
export function paintFace(ctx: CanvasRenderingContext2D, layers: readonly PaintLayer[]): void {
  for (const l of layers) {
    switch (l.area) {
      case 'lips':
        // Lips hug the mouth line: a fuller band below it, a thinner one above, both opaque in the middle.
        soften(ctx, l.color, Math.min(1, l.opacity * 1.15), FACE.mouth.x, FACE.mouth.y + 6, FACE.mouth.rx * 1.1, FACE.mouth.ry * 1.7, 0.78);
        soften(ctx, l.color, Math.min(1, l.opacity * 1.1), FACE.mouth.x, FACE.mouth.y - 5, FACE.mouth.rx, FACE.mouth.ry * 1.25, 0.78);
        break;
      case 'cheeks':
        for (const c of FACE.cheek) soften(ctx, l.color, l.opacity, c.x, c.y, 120, 80, 0.2);
        break;
      case 'eyelids':
        // The lid fold above the socket, and a second, denser pass along the lash line.
        for (const e of FACE.eye) {
          soften(ctx, l.color, Math.min(1, l.opacity * 1.2), e.x, e.y - 36, 104, 36, 0.55);
          soften(ctx, l.color, Math.min(1, l.opacity * 1.25), e.x, e.y - 4, 86, 52, 0.62);
        }
        break;
      case 'eyeliner':
        ctx.save();
        ctx.strokeStyle = withAlpha(l.color, l.opacity);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const [i, e] of FACE.eye.entries()) {
          const s = i === 0 ? -1 : 1; // outward is away from the nose
          // Along the lash line, thickening toward the outer corner, then a short upswept wing.
          ctx.lineWidth = 11;
          ctx.beginPath();
          ctx.moveTo(e.x - s * 66, e.y - 4);
          ctx.quadraticCurveTo(e.x - s * 20, e.y - 54, e.x + s * 58, e.y - 22);
          ctx.stroke();
          for (const [w, reach] of [[18, 84], [12, 112], [7, 134]] as const) {
            ctx.lineWidth = w;
            ctx.beginPath();
            ctx.moveTo(e.x + s * 30, e.y - 36);
            ctx.quadraticCurveTo(e.x + s * 70, e.y - 30, e.x + s * reach, e.y - 40 - reach * 0.3);
            ctx.stroke();
          }
        }
        ctx.restore();
        break;
    }
  }
}

/**
 * Composites makeup onto a copy of the face texture. The bare texture is kept
 * and restored when no layers are worn; the canvas texture it paints is owned
 * here and disposed with the rig.
 */
export class FaceMakeup {
  private readonly materials: THREE.Material[] = [];
  private readonly original: { map: THREE.Texture | null; shade: THREE.Texture | null }[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private texture: THREE.CanvasTexture | null = null;
  private key = '';

  constructor(vrm: VRM) {
    const seen = new Set<THREE.Material>();
    vrm.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of materialsOf(mesh)) {
        const mt = m as THREE.Material & { map?: THREE.Texture | null; shadeMultiplyTexture?: THREE.Texture | null; isOutline?: boolean };
        if (seen.has(m) || mt.isOutline || !FACE_SKIN.test(m.name) || !mt.map) continue;
        seen.add(m);
        this.materials.push(m);
        this.original.push({ map: mt.map, shade: mt.shadeMultiplyTexture ?? null });
      }
    });
  }

  /**
   * The face map is multiplied by the skin tint, so a colour painted on it comes
   * out darker and browner on deep skin. Painting each colour divided by the
   * tint (as far as the 0..1 range allows) brings it back toward what the item says.
   */
  private compensated(layers: readonly PaintLayer[]): PaintLayer[] {
    const tint = (this.materials[0] as THREE.Material & { color?: THREE.Color }).color;
    if (!tint) return [...layers];
    return layers.map((l) => {
      const c = new THREE.Color(l.color);
      c.setRGB(Math.min(1, c.r / Math.max(tint.r, 0.12)), Math.min(1, c.g / Math.max(tint.g, 0.12)), Math.min(1, c.b / Math.max(tint.b, 0.12)));
      return { ...l, color: `#${c.getHexString()}` };
    });
  }

  /** Repaints with the skin tint now on the material; call after tints change. */
  refresh(): void {
    this.apply(this.last, true);
  }

  private last: readonly PaintLayer[] = [];

  apply(requested: readonly PaintLayer[], force = false): void {
    this.last = requested;
    if (this.materials.length === 0) return;
    const layers = this.compensated(requested);
    const key = JSON.stringify(layers);
    if (key === this.key && !force) return;
    this.key = key;
    if (layers.length === 0) return this.restore();
    const source = this.original[0]!.map!.image as CanvasImageSource & { width: number; height: number };
    const size = source.width;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.canvas.height = size;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(source, 0, 0, size, size);
    ctx.save();
    ctx.scale(size / 1024, size / 1024);
    paintFace(ctx, layers);
    ctx.restore();
    if (!this.texture) {
      const base = this.original[0]!.map!;
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.flipY = base.flipY;
      this.texture.colorSpace = base.colorSpace;
      this.texture.anisotropy = base.anisotropy;
      this.texture.wrapS = base.wrapS;
      this.texture.wrapT = base.wrapT;
    }
    this.texture.needsUpdate = true;
    this.set((_, i) => ({ map: this.texture, shade: this.original[i]!.shade ? this.texture : null }));
  }

  private set(pick: (m: THREE.Material, i: number) => { map: THREE.Texture | null; shade: THREE.Texture | null }): void {
    this.materials.forEach((m, i) => {
      const mt = m as THREE.Material & { map: THREE.Texture | null; shadeMultiplyTexture: THREE.Texture | null };
      const t = pick(m, i);
      mt.map = t.map;
      mt.shadeMultiplyTexture = t.shade;
      m.needsUpdate = true;
    });
  }

  private restore(): void {
    this.set((_, i) => this.original[i]!);
  }

  dispose(): void {
    this.restore();
    this.texture?.dispose();
  }
}
