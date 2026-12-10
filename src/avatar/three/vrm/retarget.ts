import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { Euler, Quaternion, Vector3 } from 'three';
import type { Joint, Rotation } from '../poses';

/** The pose library's 17 joints, named as VRM humanoid bones. */
export const BONES: Readonly<Record<Joint, VRMHumanBoneName>> = {
  hips: 'hips',
  spine: 'spine',
  chest: 'chest',
  neck: 'neck',
  head: 'head',
  shoulderL: 'leftUpperArm',
  shoulderR: 'rightUpperArm',
  elbowL: 'leftLowerArm',
  elbowR: 'rightLowerArm',
  wristL: 'leftHand',
  wristR: 'rightHand',
  hipL: 'leftUpperLeg',
  hipR: 'rightUpperLeg',
  kneeL: 'leftLowerLeg',
  kneeR: 'rightLowerLeg',
  ankleL: 'leftFoot',
  ankleR: 'rightFoot',
};

/*
 * Poses are authored for arms hanging down (-Y). A VRM's normalized rig rests
 * in a T-pose with arms along ±X. HANG turns a T-pose arm into a hanging one,
 * so the upper arm gets pose·HANG and its children get HANG⁻¹·pose·HANG. That
 * keeps every segment's world direction identical to the authored pose.
 */
const zTurn = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
const HANG = { L: zTurn(-Math.PI / 2), R: zTurn(Math.PI / 2) };
const HANG_INV = { L: HANG.L.clone().invert(), R: HANG.R.clone().invert() };

const ARM: Partial<Record<Joint, { side: 'L' | 'R'; root: boolean }>> = {
  shoulderL: { side: 'L', root: true },
  shoulderR: { side: 'R', root: true },
  elbowL: { side: 'L', root: false },
  elbowR: { side: 'R', root: false },
  wristL: { side: 'L', root: false },
  wristR: { side: 'R', root: false },
};

const euler = new Euler();

/**
 * Writes the normalized-bone rotation for one joint into `out`.
 * `vrm0`: VRM 0.x models face -Z; after VRMUtils.rotateVRM0 their bone axes
 * mirror X and Z, so those quaternion components flip.
 */
export function boneRotation(joint: Joint, [x, y, z]: Rotation, vrm0: boolean, out: Quaternion): Quaternion {
  out.setFromEuler(euler.set(x, y, z));
  const arm = ARM[joint];
  if (arm?.root) out.multiply(HANG[arm.side]);
  else if (arm) out.premultiply(HANG_INV[arm.side]).multiply(HANG[arm.side]);
  if (vrm0) {
    out.x = -out.x;
    out.z = -out.z;
  }
  return out;
}
