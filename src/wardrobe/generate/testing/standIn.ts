import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { makeBody, type BodyData, type BoneInfo, type BoneRole, type Vec3 } from '../body';

/**
 * Test support: reads the committed stand-in .vrm straight from disk and
 * returns its skin-material body as BodyData, with no three.js involved. The
 * runtime builds the same shape from the loaded scene.
 */

interface Gltf {
  nodes: { name: string; children?: number[]; translation?: number[] }[];
  skins: { joints: number[] }[];
  meshes: { name: string; primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
  extensions: { VRM: { humanoid: { humanBones: { bone: string; node: number }[] } } };
}

const COMPONENTS: Record<number, { size: number; read: (dv: DataView, o: number) => number; max: number }> = {
  5126: { size: 4, read: (dv, o) => dv.getFloat32(o, true), max: 1 },
  5125: { size: 4, read: (dv, o) => dv.getUint32(o, true), max: 1 },
  5123: { size: 2, read: (dv, o) => dv.getUint16(o, true), max: 65535 },
  5121: { size: 1, read: (dv, o) => dv.getUint8(o), max: 255 },
};
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

let cached: BodyData | undefined;

export function loadStandInBody(): BodyData {
  if (cached) return cached;
  const buf = readFileSync(resolve(__dirname, '../../../../public/models/muse-standin.vrm'));
  const jsonLength = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLength).toString()) as Gltf;
  const bin = buf.subarray(20 + jsonLength + 8);

  const read = (index: number): Float64Array => {
    const a = gltf.accessors[index]!;
    const view = gltf.bufferViews[a.bufferView]!;
    const c = COMPONENTS[a.componentType]!;
    const width = WIDTH[a.type]!;
    const stride = view.byteStride ?? c.size * width;
    const base = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const out = new Float64Array(a.count * width);
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < width; k++) out[i * width + k] = c.read(dv, base + i * stride + k * c.size) / (a.normalized ? c.max : 1);
    return out;
  };

  const body = gltf.meshes.find((m) => m.name.startsWith('Body'))!;
  const skinPrims = body.primitives.filter((p) => /_SKIN/.test(gltf.materials[p.material]!.name));
  const p0 = skinPrims[0]!;
  const position = Float32Array.from(read(p0.attributes.POSITION!));
  const normal = Float32Array.from(read(p0.attributes.NORMAL!));
  const skinIndex = Uint16Array.from(read(p0.attributes.JOINTS_0!));
  const skinWeight = Float32Array.from(read(p0.attributes.WEIGHTS_0!));
  const index = Uint32Array.from(skinPrims.flatMap((p) => Array.from(read(p.indices))));

  const parent = new Map<number, number>();
  gltf.nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
  const humanOf = new Map(gltf.extensions.VRM.humanoid.humanBones.map((h) => [h.node, h.bone] as const));
  const world = (node: number): Vec3 => {
    const p: [number, number, number] = [0, 0, 0];
    for (let n: number | undefined = node; n !== undefined; n = parent.get(n)) {
      const t = gltf.nodes[n]!.translation ?? [0, 0, 0];
      p[0] += t[0]!;
      p[1] += t[1]!;
      p[2] += t[2]!;
    }
    return p;
  };
  const bones: BoneInfo[] = gltf.skins[1]!.joints.map((node) => {
    let role: BoneRole = 'other';
    for (let n: number | undefined = node; n !== undefined; n = parent.get(n)) {
      const h = humanOf.get(n);
      if (h) {
        // VRM 0.x thumbs are proximal/intermediate/distal; the runtime sees the VRM 1.0 names.
        role = h.replace(/Thumb(Proximal|Intermediate)$/, (_m, joint: string) => (joint === 'Proximal' ? 'ThumbMetacarpal' : 'ThumbProximal')) as VRMHumanBoneName;
        break;
      }
    }
    return { role, position: world(node) };
  });

  cached = makeBody({ position, normal, skinIndex, skinWeight, index, bones });
  return cached;
}
