import { Euler, Quaternion, Vector3 } from 'three';
import type { Joint, Rotation } from '../poses';
import { boneRotation } from './retarget';

const q = (joint: Joint, r: Rotation) => boneRotation(joint, r, false, new Quaternion());
const authored = (r: Rotation) => new Quaternion().setFromEuler(new Euler(...r));

/** World direction of each arm segment when a chain of rotations is applied. */
const chain = (rest: Vector3, rotations: Quaternion[]) => {
  const acc = new Quaternion();
  return rotations.map((r) => rest.clone().applyQuaternion(acc.multiply(r)));
};

const random = (seed: number): Rotation => {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  const f = (k: number) => ((Math.sin(s + k) + 1) / 2 - 0.5) * 3;
  return [f(1), f(2), f(3)];
};

describe('retargeting authored poses onto a VRM T-pose rig', () => {
  it('hangs the arms down at rest', () => {
    const left = new Vector3(1, 0, 0).applyQuaternion(q('shoulderL', [0, 0, 0]));
    const right = new Vector3(-1, 0, 0).applyQuaternion(q('shoulderR', [0, 0, 0]));
    expect(left.y).toBeCloseTo(-1);
    expect(right.y).toBeCloseTo(-1);
  });

  it.each([1, 2, 3, 4, 5])('keeps every arm segment pointing where the pose says (seed %i)', (seed) => {
    for (const [side, rest] of [['L', new Vector3(1, 0, 0)], ['R', new Vector3(-1, 0, 0)]] as const) {
      const pose = [random(seed), random(seed + 10), random(seed + 20)];
      const joints = [`shoulder${side}`, `elbow${side}`, `wrist${side}`] as const;
      const vrm = chain(rest, joints.map((j, i) => q(j, pose[i]!)));
      const expected = chain(new Vector3(0, -1, 0), pose.map(authored));
      vrm.forEach((v, i) => expect(v.distanceTo(expected[i]!)).toBeLessThan(1e-6));
    }
  });

  it('passes legs and spine through unchanged', () => {
    const r: Rotation = [0.3, -0.2, 0.1];
    expect(q('kneeL', r).angleTo(authored(r))).toBeLessThan(1e-9);
    expect(q('head', r).angleTo(authored(r))).toBeLessThan(1e-9);
  });
});
