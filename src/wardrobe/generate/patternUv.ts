import { groupWeight, type BoneInfo } from './body';
import { MeshBuilder, vertexCount, type GarmentMesh } from './mesh';
import type { BodyModel } from './model';

/**
 * Pattern coordinates, in metres, wrapped around the part of the body a vertex
 * rides on: the torso and skirts around the spine, each leg around its own
 * axis, each arm around its arm. The wrap is quantised to a whole number of
 * repeats, so a stripe that goes round the body closes on itself with no seam
 * and no projection blend. `u` runs round the limb, `v` along it (up for the
 * torso and legs, out from the shoulder for arms).
 */

const REF_RADIUS = { torso: 0.14, leg: 0.075, arm: 0.04 } as const;

interface Axis {
  /** A point on the axis and its unit direction. */
  readonly o: readonly [number, number, number];
  readonly d: readonly [number, number, number];
  readonly radius: number;
}

const boneAt = (bones: readonly BoneInfo[], role: string): BoneInfo | undefined => bones.find((b) => b.role === role);

function limbAxes(model: BodyModel): { torso: Axis; legs: [Axis, Axis]; arms: [Axis, Axis] } {
  const { bones } = model.body;
  const spine = boneAt(bones, 'spine')?.position ?? [0, 1, 0];
  const pick = (side: 'left' | 'right', top: string, end: string, radius: number): Axis => {
    const a = boneAt(bones, `${side}${top}`)?.position ?? [0, 1, 0];
    const b = boneAt(bones, `${side}${end}`)?.position ?? [0, 0, 0];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return { o: a, d: [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len], radius };
  };
  // Legs run straight down from the hip joint, whatever the foot's posture.
  const leg = (side: 'left' | 'right'): Axis => {
    const a = boneAt(bones, `${side}UpperLeg`)?.position ?? [0, 0.9, 0];
    return { o: a, d: [0, -1, 0], radius: REF_RADIUS.leg };
  };
  return {
    torso: { o: [0, 0, spine[2]], d: [0, 1, 0], radius: REF_RADIUS.torso },
    legs: [leg('left'), leg('right')],
    arms: [pick('left', 'UpperArm', 'Hand', REF_RADIUS.arm), pick('right', 'UpperArm', 'Hand', REF_RADIUS.arm)],
  };
}

/** Angle of `p` around `axis`, measured from straight up (or forward for a vertical axis), and distance along it. */
function wrap(axis: Axis, px: number, py: number, pz: number, front: number, out: Float64Array): void {
  const rx = px - axis.o[0], ry = py - axis.o[1], rz = pz - axis.o[2];
  const along = rx * axis.d[0] + ry * axis.d[1] + rz * axis.d[2];
  const qx = rx - axis.d[0] * along, qy = ry - axis.d[1] * along, qz = rz - axis.d[2] * along;
  // Reference direction perpendicular to the axis: forward for vertical axes, up for horizontal ones.
  const vertical = Math.abs(axis.d[1]) > 0.7;
  const fx = 0, fy = vertical ? 0 : 1, fz = vertical ? front : 0;
  const ex = axis.d[1] * fz - axis.d[2] * fy, ey = axis.d[2] * fx - axis.d[0] * fz, ez = axis.d[0] * fy - axis.d[1] * fx;
  out[0] = Math.atan2(qx * ex + qy * ey + qz * ez, qx * fx + qy * fy + qz * fz);
  out[1] = along;
}

const AXIS_COUNT = 5;

/**
 * Attaches pattern coordinates (see above) to a finished garment mesh, for a
 * pattern repeating every `scale` metres. Each triangle picks the axis most of
 * its vertices ride on and unwraps its angles around it; a vertex whose
 * coordinates differ between triangles (along the wrap seam and where an arm or
 * leg meets the torso) is duplicated, so no triangle ever interpolates across
 * a discontinuity. `torsoOnly` wraps everything round the centre line, for
 * garments (skirts) whose weights are authored rather than copied from skin.
 * Deterministic.
 */
export function attachPatternUv(model: BodyModel, mesh: GarmentMesh, scale: number, torsoOnly = false): GarmentMesh {
  const { body } = model;
  const { landmarks: L } = body;
  const axes = limbAxes(model);
  const list: Axis[] = [axes.torso, axes.legs[0], axes.legs[1], axes.arms[0], axes.arms[1]];
  const period = list.map((a) => Math.max(1, Math.round((2 * Math.PI * a.radius) / scale)) * scale);
  const n = vertexCount(mesh);
  const skin = { skinIndex: mesh.skinIndex, skinWeight: mesh.skinWeight, bones: body.bones };

  // Which axis each vertex rides on, as a vote.
  const own = new Uint8Array(n);
  for (let v = 0; v < n; v++) {
    const x = mesh.position[v * 3]!, y = mesh.position[v * 3 + 1]!;
    const arm = groupWeight(skin, v, 'arm') + groupWeight(skin, v, 'hand');
    const leg = groupWeight(skin, v, 'leg') + groupWeight(skin, v, 'foot');
    const side = x < 0 ? 0 : 1;
    if (torsoOnly) continue;
    own[v] = arm > 0.55 && Math.abs(x) > L.shoulderX * 0.7 ? 3 + side : leg > 0.55 && y < L.crotchY + 0.04 ? 1 + side : 0;
  }

  const out = new MeshBuilder();
  const uv: number[] = [];
  const copies = new Map<number, number>();
  const index: number[] = [];
  const votes = new Int32Array(AXIS_COUNT);
  const w = new Float64Array(2);
  const ru = new Float64Array(3), rv = new Float64Array(3), shifts = new Int32Array(3);
  for (let t = 0; t < mesh.index.length; t += 3) {
    votes.fill(0);
    for (let k = 0; k < 3; k++) votes[own[mesh.index[t + k]!]!]!++;
    let axisId = 0;
    for (let a = 1; a < AXIS_COUNT; a++) if (votes[a]! > votes[axisId]!) axisId = a;
    const axis = list[axisId]!;
    const per = period[axisId]!;
    for (let k = 0; k < 3; k++) {
      const v = mesh.index[t + k]!;
      const py = mesh.position[v * 3 + 1]!;
      wrap(axis, mesh.position[v * 3]!, py, mesh.position[v * 3 + 2]!, L.front, w);
      ru[k] = (w[0]! / (2 * Math.PI)) * per;
      rv[k] = axisId <= 2 ? py : w[1]!;
    }
    for (let k = 0; k < 3; k++) shifts[k] = Math.round((ru[0]! - ru[k]!) / per);
    for (let k = 0; k < 3; k++) {
      const vertex = mesh.index[t + k]!;
      const key = (vertex * AXIS_COUNT + axisId) * 64 + shifts[k]! + 32;
      let id = copies.get(key);
      if (id === undefined) {
        id = out.copy(mesh, vertex);
        uv.push(ru[k]! + shifts[k]! * per, rv[k]!);
        copies.set(key, id);
      }
      index.push(id);
    }
  }
  out.index = index;
  return { ...out.build(), uv: Float32Array.from(uv) };
}
