import { VRMHumanBoneList, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { makeBody, type BodyGeometry, type BoneInfo, type BoneRole } from '../../../wardrobe/generate/body';
import { prepareBody, type BodyModel } from '../../../wardrobe/generate/model';

/** The stand-in's body skin primitives are the ones with this material, on the Body mesh (the Face mesh has its own skin). */
const BODY_SKIN = /Body_\d+_SKIN/;

export interface SkinPrimitive {
  readonly mesh: THREE.SkinnedMesh;
  /** First triangle of this primitive in the concatenated body. */
  readonly triangleOffset: number;
}

export interface LoadedBody {
  readonly model: BodyModel;
  readonly skin: readonly SkinPrimitive[];
  readonly skeleton: THREE.Skeleton;
  readonly bindMatrix: THREE.Matrix4;
  /** Where garments are added so they share the body's transform. */
  readonly parent: THREE.Object3D;
}

export const materialsOf = (mesh: THREE.Mesh): THREE.Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

/** Reads the loaded VRM's body into the generator's plain-array BodyData, or null if it has no recognisable body. */
export function bodyFromVrm(vrm: VRM): LoadedBody | null {
  const skin: THREE.SkinnedMesh[] = [];
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && BODY_SKIN.test(materialsOf(mesh)[0]?.name ?? '')) skin.push(mesh);
  });
  const first = skin[0];
  if (!first) return null;
  const { skeleton, bindMatrix } = first;

  const humanOf = new Map<THREE.Object3D, VRMHumanBoneName>();
  for (const name of VRMHumanBoneList) {
    const node = vrm.humanoid.getRawBoneNode(name);
    if (node) humanOf.set(node, name);
  }
  const toLocal = bindMatrix.clone().invert();
  const bones: BoneInfo[] = skeleton.bones.map((bone, i) => {
    let role: BoneRole = 'other';
    for (let n: THREE.Object3D | null = bone; n; n = n.parent) {
      const h = humanOf.get(n);
      if (h) {
        role = h;
        break;
      }
    }
    const p = new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[i]!.clone().invert().premultiply(toLocal));
    return { role, position: [p.x, p.y, p.z] };
  });

  const vertexTotal = skin.reduce((s, m) => s + m.geometry.attributes.position!.count, 0);
  const indexTotal = skin.reduce((s, m) => s + (m.geometry.index?.count ?? 0), 0);
  const position = new Float32Array(vertexTotal * 3);
  const normal = new Float32Array(vertexTotal * 3);
  const skinIndex = new Uint16Array(vertexTotal * 4);
  const skinWeight = new Float32Array(vertexTotal * 4);
  const index = new Uint32Array(indexTotal);
  const prims: SkinPrimitive[] = [];
  let v0 = 0;
  let i0 = 0;
  for (const mesh of skin) {
    const g = mesh.geometry;
    const count = g.attributes.position!.count;
    const read = (name: string, out: Float32Array | Uint16Array, width: number) => {
      const a = g.attributes[name] as THREE.BufferAttribute;
      for (let v = 0; v < count; v++) for (let c = 0; c < width; c++) out[(v0 + v) * width + c] = [a.getX, a.getY, a.getZ, a.getW][c]!.call(a, v);
    };
    read('position', position, 3);
    read('normal', normal, 3);
    read('skinIndex', skinIndex, 4);
    read('skinWeight', skinWeight, 4);
    const ix = g.index!;
    for (let k = 0; k < ix.count; k++) index[i0 + k] = v0 + ix.getX(k);
    prims.push({ mesh, triangleOffset: i0 / 3 });
    v0 += count;
    i0 += ix.count;
  }
  const geometry: BodyGeometry = { position, normal, skinIndex, skinWeight, index, bones };
  return { model: prepareBody(makeBody(geometry)), skin: prims, skeleton, bindMatrix, parent: first.parent ?? vrm.scene };
}
