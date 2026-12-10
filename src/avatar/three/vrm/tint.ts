import * as THREE from 'three';

export type TintSlot = 'skin' | 'hair' | 'outfit' | 'shoes';
export type Tints = Readonly<Record<TintSlot, string>>;

/** VRoid names materials by part: ..._Body_00_SKIN, ..._Hair_00_HAIR_01, ..._Onepice_01_CLOTH. */
export function slotOf(materialName: string): TintSlot | null {
  if (/Shoes.*_CLOTH/.test(materialName)) return 'shoes';
  if (/_SKIN\b|_SKIN$/.test(materialName)) return 'skin';
  if (/_HAIR(_\d+)?\b/.test(materialName)) return 'hair';
  if (/_CLOTH\b/.test(materialName)) return 'outfit';
  return null;
}

/**
 * Factor that turns a texture whose average is `average` into one whose
 * average is `target`, keeping its shading and detail.
 */
export function tintFactor(target: THREE.Color, average: THREE.Color, out = new THREE.Color()): THREE.Color {
  const ch = (t: number, a: number) => Math.min(2, t / Math.max(a, 0.04));
  return out.setRGB(ch(target.r, average.r), ch(target.g, average.g), ch(target.b, average.b));
}

interface Tintable extends THREE.Material {
  color: THREE.Color;
  shadeColorFactor?: THREE.Color;
  map?: THREE.Texture | null;
}

interface Base {
  color: THREE.Color;
  shade?: THREE.Color;
  average: THREE.Color;
}

const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

/** Alpha-weighted average colour of a texture, in linear space. */
function averageColor(texture: THREE.Texture | null | undefined): THREE.Color {
  const image = texture?.image as CanvasImageSource | undefined;
  const ctx = image ? canvas?.getContext('2d', { willReadFrequently: true }) : null;
  if (!image || !ctx || !canvas) return new THREE.Color(1, 1, 1);
  canvas.width = canvas.height = 32;
  ctx.clearRect(0, 0, 32, 32);
  ctx.drawImage(image, 0, 0, 32, 32);
  const px = ctx.getImageData(0, 0, 32, 32).data;
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]! / 255;
    r += px[i]! * a;
    g += px[i + 1]! * a;
    b += px[i + 2]! * a;
    w += a;
  }
  if (w === 0) return new THREE.Color(1, 1, 1);
  return new THREE.Color().setRGB(r / w / 255, g / w / 255, b / w / 255, THREE.SRGBColorSpace);
}

const isTintable = (m: THREE.Material): m is Tintable => (m as Tintable).color instanceof THREE.Color;

const factor = new THREE.Color();
const target = new THREE.Color();

/**
 * Recolours skin, hair and outfit materials. Idempotent: always derived from
 * the material's original colours, so calling it again with new tints is safe.
 */
export function applyTints(root: THREE.Object3D, tints: Tints): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const slot = slotOf(material.name);
      if (!slot || !isTintable(material)) continue;
      const base = (material.userData.museBase ??= {
        color: material.color.clone(),
        shade: material.shadeColorFactor?.clone(),
        average: averageColor(material.map).multiply(material.color),
      }) as Base;
      tintFactor(target.set(tints[slot]), base.average, factor);
      material.color.copy(base.color).multiply(factor);
      if (base.shade && material.shadeColorFactor) material.shadeColorFactor.copy(base.shade).multiply(factor);
    }
  });
}
