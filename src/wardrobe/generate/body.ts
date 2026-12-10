import type { VRMHumanBoneName } from '@pixiv/three-vrm';

/**
 * The base body as plain typed arrays: the one input to the region classifier
 * and every garment generator. It is read from the loaded VRM at runtime
 * (`bodyFromMeshes`, in the renderer) and from the .vrm file in tests, so the
 * generator never touches three.js scene objects.
 *
 * Coordinates are bind-pose, model space, metres. A VRM 0.x model faces -Z,
 * so nothing here assumes which way is front: `Landmarks.front` says.
 */

export type Vec3 = readonly [number, number, number];

/** What a skin joint is, after climbing to the nearest humanoid ancestor: a bust spring bone is `upperChest`. */
export type BoneRole = VRMHumanBoneName | 'other';

export interface BoneInfo {
  readonly role: BoneRole;
  /** Bind-pose position in model space. */
  readonly position: Vec3;
}

export interface BodyGeometry {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** Four joint indices per vertex, into `bones`. */
  readonly skinIndex: Uint16Array;
  readonly skinWeight: Float32Array;
  /** Triangle list over the vertices. */
  readonly index: Uint32Array;
  readonly bones: readonly BoneInfo[];
}

/** Heights and distances read off the skeleton and mesh, so recipes adapt to the body they are worn on. */
export interface Landmarks {
  /** +1 when the body faces +Z, -1 when it faces -Z. */
  readonly front: 1 | -1;
  readonly floorY: number;
  readonly ankleY: number;
  readonly kneeY: number;
  /** Where the legs join. */
  readonly crotchY: number;
  readonly hipJointY: number;
  /** Narrowest point of the trunk. */
  readonly waistY: number;
  readonly underBustY: number;
  /** Top of the trunk where the arms attach (armpit height). */
  readonly armpitY: number;
  readonly shoulderY: number;
  /** Base of the neck, where a collar sits. */
  readonly neckBaseY: number;
  /** Distance of the shoulder, elbow and wrist joints from the midline. */
  readonly shoulderX: number;
  readonly elbowX: number;
  readonly wristX: number;
}

/** Anything with skin weights: the body, or a garment cut from it. */
export type SkinSource = Pick<BodyGeometry, 'skinIndex' | 'skinWeight' | 'bones'>;

export interface BodyData extends BodyGeometry {
  readonly landmarks: Landmarks;
}

/** Groups of roles that a garment treats as one limb or trunk part. */
export const ROLE_GROUPS = {
  arm: ['leftShoulder', 'rightShoulder', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm'],
  hand: [
    'leftHand', 'rightHand',
    'leftThumbMetacarpal', 'rightThumbMetacarpal', 'leftThumbProximal', 'rightThumbProximal', 'leftThumbDistal', 'rightThumbDistal',
    'leftIndexProximal', 'rightIndexProximal', 'leftIndexIntermediate', 'rightIndexIntermediate', 'leftIndexDistal', 'rightIndexDistal',
    'leftMiddleProximal', 'rightMiddleProximal', 'leftMiddleIntermediate', 'rightMiddleIntermediate', 'leftMiddleDistal', 'rightMiddleDistal',
    'leftRingProximal', 'rightRingProximal', 'leftRingIntermediate', 'rightRingIntermediate', 'leftRingDistal', 'rightRingDistal',
    'leftLittleProximal', 'rightLittleProximal', 'leftLittleIntermediate', 'rightLittleIntermediate', 'leftLittleDistal', 'rightLittleDistal',
  ],
  leg: ['leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'],
  foot: ['leftFoot', 'rightFoot', 'leftToes', 'rightToes'],
} as const satisfies Record<string, readonly VRMHumanBoneName[]>;
export type RoleGroup = keyof typeof ROLE_GROUPS;

const GROUP_OF = new Map<BoneRole, RoleGroup>();
for (const [group, roles] of Object.entries(ROLE_GROUPS) as [RoleGroup, readonly BoneRole[]][]) for (const r of roles) GROUP_OF.set(r, group);

export const groupOfRole = (role: BoneRole): RoleGroup | undefined => GROUP_OF.get(role);

/** Total skin weight vertex `v` puts on bones of `group`. */
export function groupWeight(body: SkinSource, v: number, group: RoleGroup): number {
  let w = 0;
  for (let k = 0; k < 4; k++) {
    const weight = body.skinWeight[v * 4 + k]!;
    if (weight > 0 && groupOfRole(body.bones[body.skinIndex[v * 4 + k]!]!.role) === group) w += weight;
  }
  return w;
}

/** Total skin weight on one bone role. */
export function roleWeight(body: SkinSource, v: number, ...roles: BoneRole[]): number {
  let w = 0;
  for (let k = 0; k < 4; k++) {
    const weight = body.skinWeight[v * 4 + k]!;
    if (weight > 0 && roles.includes(body.bones[body.skinIndex[v * 4 + k]!]!.role)) w += weight;
  }
  return w;
}

const first = (bones: readonly BoneInfo[], ...roles: BoneRole[]): BoneInfo | undefined => bones.find((b) => roles.includes(b.role));
const need = (b: BoneInfo | undefined, name: string): BoneInfo => {
  if (!b) throw new Error(`body has no ${name} bone`);
  return b;
};

/** Reads the landmarks off the skeleton, with the crotch height found from the mesh. */
export function computeLandmarks(g: BodyGeometry): Landmarks {
  const b = g.bones;
  const hips = need(first(b, 'hips'), 'hips');
  const spine = need(first(b, 'spine'), 'spine');
  const chest = need(first(b, 'chest'), 'chest');
  const upperChest = first(b, 'upperChest') ?? chest;
  const neck = need(first(b, 'neck'), 'neck');
  const shoulder = need(first(b, 'leftShoulder'), 'shoulder');
  const upperArm = need(first(b, 'leftUpperArm'), 'upper arm');
  const lowerArm = need(first(b, 'leftLowerArm'), 'lower arm');
  const hand = need(first(b, 'leftHand'), 'hand');
  const upperLeg = need(first(b, 'leftUpperLeg'), 'upper leg');
  const lowerLeg = need(first(b, 'leftLowerLeg'), 'lower leg');
  const foot = need(first(b, 'leftFoot'), 'foot');
  const toes = need(first(b, 'leftToes'), 'toes');
  const front: 1 | -1 = toes.position[2] >= foot.position[2] ? 1 : -1;

  // VRM stands on y = 0 in its bind pose. The bare skin is modelled in a heel
  // posture, so its own lowest vertex can sit above the floor; never trust it
  // to be the floor, only to dip below it.
  let floorY = 0;
  for (let i = 1; i < g.position.length; i += 3) floorY = Math.min(floorY, g.position[i]!);

  // The crotch is the highest point of leg-dominated skin near the midline.
  let crotchY = -Infinity;
  const legW = (v: number) => groupWeight(g, v, 'leg');
  for (let v = 0; v < g.position.length / 3; v++) {
    if (Math.abs(g.position[v * 3]!) < 0.03 && g.position[v * 3 + 1]! < hips.position[1] && legW(v) > 0.7) crotchY = Math.max(crotchY, g.position[v * 3 + 1]!);
  }
  if (!Number.isFinite(crotchY)) crotchY = upperLeg.position[1] - 0.17;

  return {
    front,
    floorY,
    ankleY: foot.position[1],
    kneeY: lowerLeg.position[1],
    crotchY,
    hipJointY: upperLeg.position[1],
    waistY: (hips.position[1] + spine.position[1]) / 2,
    underBustY: chest.position[1] + 0.03,
    armpitY: upperChest.position[1],
    shoulderY: shoulder.position[1],
    neckBaseY: neck.position[1],
    shoulderX: Math.abs(upperArm.position[0]),
    elbowX: Math.abs(lowerArm.position[0]),
    wristX: Math.abs(hand.position[0]),
  };
}

export function makeBody(geometry: BodyGeometry): BodyData {
  return { ...geometry, landmarks: computeLandmarks(geometry) };
}
