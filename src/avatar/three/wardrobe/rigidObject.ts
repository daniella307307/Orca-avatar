import type { MToonMaterial, VRM } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { buildRigid, type Finish, type Primitive, type RigidPart } from '../../../wardrobe/generate/rigid';
import type { RigidRecipe } from '../../../wardrobe/generate/recipe';
import { colorsFor } from './garmentObject';
import { createCloth } from './fabricMaterial';

function geometryFor(shape: Primitive): THREE.BufferGeometry {
  switch (shape.type) {
    case 'sphere':
      return new THREE.SphereGeometry(shape.radius, 20, 14);
    case 'box':
      return new THREE.BoxGeometry(...shape.size);
    case 'cylinder':
      return new THREE.CylinderGeometry(shape.top, shape.bottom, shape.height, 36, 1, shape.open ?? false, 0, shape.arc ?? Math.PI * 2);
    case 'torus':
      return new THREE.TorusGeometry(shape.radius, shape.tube, 10, 40, shape.arc ?? Math.PI * 2);
    case 'cone':
      return new THREE.ConeGeometry(shape.radius, shape.height, 20);
    case 'tube':
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(shape.points.map((p) => new THREE.Vector3(...p)), shape.closed ?? false), shape.points.length * 10, shape.radius, 8, shape.closed ?? false);
  }
}

/** Pattern coordinates for a primitive: each vertex projects along its normal's dominant axis, in metres of the primitive's own space. */
function planarUv(g: THREE.BufferGeometry): THREE.BufferAttribute {
  const p = g.attributes.position!, nrm = g.attributes.normal!;
  const uv = new Float32Array(p.count * 2);
  for (let v = 0; v < p.count; v++) {
    const ax = Math.abs(nrm.getX(v)), ay = Math.abs(nrm.getY(v)), az = Math.abs(nrm.getZ(v));
    const [u, w] = ay >= ax && ay >= az ? [p.getX(v), p.getZ(v)] : ax >= az ? [p.getZ(v), p.getY(v)] : [p.getX(v), p.getY(v)];
    uv[v * 2] = u;
    uv[v * 2 + 1] = w;
  }
  return new THREE.BufferAttribute(uv, 2);
}

function surfaceMaterial(finish: Exclude<Finish, 'cloth'>, color: string): THREE.Material {
  switch (finish) {
    case 'metal':
      return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.24 });
    case 'pearl':
      return new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.22 });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({ color: '#1d1220', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55 });
  }
}

/** What a rigid item mounted on the avatar owns. */
export interface RigidObject {
  attach(): void;
  detach(): void;
  dispose(): void;
}

/** Builds a rigid recipe's meshes and mounts them on the VRM's bones (half-turned on VRM 0.x rigs, like the attachments). */
export function buildRigidObject(vrm: VRM, recipe: RigidRecipe, colors: readonly string[], template: MToonMaterial | undefined): RigidObject {
  const flip = vrm.meta.metaVersion === '0' ? Math.PI : 0;
  const mounted: { parent: THREE.Object3D; group: THREE.Group }[] = [];
  const disposables: { dispose(): void }[] = [];
  for (const mount of buildRigid(recipe.kind, recipe.size)) {
    const bone = vrm.humanoid.getNormalizedBoneNode(mount.bone);
    if (!bone) continue;
    const outer = new THREE.Group();
    outer.rotation.y = flip;
    const inner = new THREE.Group();
    inner.position.set(...mount.position);
    if (mount.rotation) inner.rotation.set(...mount.rotation);
    inner.scale.setScalar(mount.scale ?? 1);
    outer.add(inner);
    for (const part of mount.parts as readonly RigidPart[]) {
      const geometry = geometryFor(part.shape);
      geometry.setAttribute('bindPos', geometry.attributes.position!.clone());
      geometry.setAttribute('patUv', planarUv(geometry));
      disposables.push(geometry);
      const tone = colorsFor(part.tone, colors);
      let mesh: THREE.Mesh;
      if (part.finish === 'cloth') {
        const materials = createCloth({ colors: tone, fabric: part.tone === 'primary' ? recipe.fabric : { pattern: 'solid' }, outline: part.outline ?? false, template });
        if (materials.length > 1) {
          const count = geometry.index?.count ?? geometry.attributes.position!.count;
          geometry.addGroup(0, count, 0);
          geometry.addGroup(0, count, 1);
        }
        mesh = new THREE.Mesh(geometry, materials.length > 1 ? materials : materials[0]!);
        disposables.push(...materials);
      } else {
        const material = surfaceMaterial(part.finish, tone[0] ?? '#e7bd68');
        mesh = new THREE.Mesh(geometry, material);
        disposables.push(material);
      }
      mesh.position.set(...part.position);
      if (part.rotation) mesh.rotation.set(...part.rotation);
      if (part.scale) mesh.scale.set(...part.scale);
      inner.add(mesh);
    }
    mounted.push({ parent: bone, group: outer });
  }
  return {
    attach: () => mounted.forEach((m) => m.parent.add(m.group)),
    detach: () => mounted.forEach((m) => m.group.removeFromParent()),
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
