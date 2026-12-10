import type { MToonMaterial } from '@pixiv/three-vrm';
import * as THREE from 'three';
import type { GarmentPart, Tone } from '../../../wardrobe/generate/model';
import { recomputeNormals, type GarmentMesh } from '../../../wardrobe/generate/mesh';
import { createCloth } from './fabricMaterial';
import type { LoadedBody } from './bodyFromVrm';
import { layeredPositions, type LayerPlan } from '../../../wardrobe/generate/layers';
import { ringOf, tightPositions, type Ring, type SkinIndex } from '../../../wardrobe/generate/tight';

/** The geometry of one garment part. `bindPos` is the unskinned position the fabric pattern reads. */
export function geometryOf(mesh: GarmentMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  g.setAttribute('bindPos', new THREE.BufferAttribute(mesh.position.slice(), 3));
  g.setAttribute('patUv', new THREE.BufferAttribute(mesh.uv ?? new Float32Array((mesh.position.length / 3) * 2), 2));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(mesh.skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(mesh.skinWeight, 4));
  g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  return g;
}

/** A colour a step deeper, for collars and lapels that sit against the jacket. */
function deepen(hex: string): string {
  return `#${new THREE.Color(hex).multiplyScalar(0.84).getHexString()}`;
}

/** The variant colours a part of this tone is painted with. */
export function colorsFor(tone: Tone, colors: readonly string[], colorIndex = 0): string[] {
  const base = colors[0] ?? '#ffffff';
  switch (tone) {
    case 'primary':
      return colorIndex > 0 && colors[colorIndex] ? [colors[colorIndex]!, ...colors.filter((_, i) => i !== colorIndex)] : [...colors];
    case 'secondary':
      return [colors[1] ?? base];
    case 'tertiary':
      return [colors[2] ?? colors[1] ?? base];
    case 'dark':
      return ['#2a2128'];
    case 'trim':
      return [deepen(base)];
  }
}

/** A garment in the scene: skinned meshes bound to the body's skeleton, plus what to dispose with them. */
export interface GarmentObject {
  readonly group: THREE.Group;
  /**
   * Presses the cloth down onto the body (`tightPositions`) inside each zone, leaving it loose elsewhere.
   * A zone eases from loose at height `from` to tight at height `to` (either direction), so cloth keeps
   * hanging free where nothing covers it: a tee hem below a short jacket, a blouse above a skirt's waist.
   * The tight positions are made on first use and kept. No zones puts everything back.
   */
  press(plan: LayerPlan | null, skin: () => SkinIndex): void;
  /** The outline of the lowest `height` metres of the cloth, for what is worn under it to be held inside. */
  hemRing(height?: number): Ring | null;
  /** Height of the lowest part of the cloth (its hem). */
  hemY(): number;
  /** Height of the highest part of the cloth. */
  topY(): number;
  dispose(): void;
}

export function buildGarmentObject(loaded: LoadedBody, parts: readonly GarmentPart[], colors: readonly string[], template: MToonMaterial | undefined): GarmentObject {
  const group = new THREE.Group();
  group.name = 'garment';
  const disposables: { dispose(): void }[] = [];
  const layers: { geometry: THREE.BufferGeometry; mesh: GarmentMesh; loose: THREE.BufferAttribute; tight: Map<number, THREE.BufferAttribute>; analytic: boolean; looseNormal: THREE.BufferAttribute }[] = [];
  for (const part of parts) {
    const geometry = geometryOf(part.mesh);
    const materials = createCloth({ colors: colorsFor(part.tone, colors, part.colorIndex), fabric: part.tone === 'primary' ? part.fabric : { pattern: 'solid' }, outline: part.outline, template });
    if (materials.length > 1) {
      const count = part.mesh.index.length;
      geometry.addGroup(0, count, 0);
      geometry.addGroup(0, count, 1);
    }
    const mesh = new THREE.SkinnedMesh(geometry, materials.length > 1 ? materials : materials[0]!);
    mesh.frustumCulled = false;
    mesh.name = `garment-${part.tone}`;
    mesh.bind(loaded.skeleton, loaded.bindMatrix);
    group.add(mesh);
    layers.push({ geometry, mesh: part.mesh, loose: geometry.getAttribute('position') as THREE.BufferAttribute, tight: new Map(), analytic: part.wrap === 'torso', looseNormal: geometry.getAttribute('normal') as THREE.BufferAttribute });
    disposables.push(geometry, ...materials);
  }
  let pressKey = '';
  const extreme = (pick: (a: number, b: number) => number, start: number): number => {
    let r = start;
    for (const l of layers) {
      const a = l.loose.array as Float32Array;
      for (let i = 1; i < a.length; i += 3) r = pick(r, a[i]!);
    }
    return r;
  };
  return {
    group,
    hemY: () => extreme(Math.min, Infinity),
    topY: () => extreme(Math.max, -Infinity),
    hemRing(height) {
      const all: number[] = [];
      for (const l of layers) all.push(...(l.loose.array as Float32Array));
      return ringOf(Float32Array.from(all), extreme(Math.min, Infinity), height);
    },
    press(plan, skin) {
      const key = plan ? `${plan.floor}/${plan.zones.map((z) => `${z.from.toFixed(3)}:${z.to.toFixed(3)}`).join(',')}|${plan.hold ? `${plan.hold.y.toFixed(3)}:${plan.hold.cx.toFixed(3)}:${plan.hold.cz.toFixed(3)}:${plan.hold.reach.join(',')}` : ''}` : '';
      if (key === pressKey) return;
      pressKey = key;
      for (const l of layers) {
        if (!plan || (plan.zones.length === 0 && !plan.hold)) {
          l.geometry.setAttribute('position', l.loose);
          l.geometry.setAttribute('normal', l.looseNormal);
        } else {
          // A skirt is an analytic ring, not cut from the skin: pressing it row by row would fold its pleats, so it is only held.
          let tight = l.tight.get(plan.floor);
          if (!tight && !l.analytic) l.tight.set(plan.floor, (tight = new THREE.BufferAttribute(tightPositions(skin(), l.mesh, plan.floor), 3)));
          const out = layeredPositions(l.loose.array as Float32Array, (tight?.array as Float32Array | undefined) ?? null, plan, l.analytic);
          l.geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
          // Shading follows the pressed surface, not the draped one it replaced.
          l.geometry.setAttribute('normal', new THREE.BufferAttribute(recomputeNormals({ ...l.mesh, position: out }, l.mesh.normal), 3));
        }
        l.geometry.computeBoundingSphere();
      }
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
