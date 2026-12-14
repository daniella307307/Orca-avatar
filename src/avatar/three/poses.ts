import type { PoseId } from '../customization/catalog';
import type { AvatarState } from '../engine/states';

export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR',
  'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR',
] as const;

export type Joint = (typeof JOINTS)[number];
export type Rotation = readonly [x: number, y: number, z: number];
export type JointPose = Partial<Record<Joint, Rotation>>;

export interface Expression {
  readonly smile: number;
  readonly browUp: number;
  readonly mouthOpen: number;
  readonly gazeX: number;
  readonly gazeY: number;
}

export interface PoseFrame {
  readonly joints: JointPose;
  readonly lift: number;
  readonly turn: number;
  readonly expression: Expression;
  readonly prop: 'none' | 'book' | 'tablet';
  readonly sparkle: boolean;
}

/*
 * Conventions: she faces +Z with Y up. Left limbs sit on +X. Arms are
 * authored hanging down; vrm/retarget.ts maps them onto a T-pose rig.
 * shoulder z+ raises the left arm sideways, x- swings an arm forward.
 * knee x+ bends the shin back, hip x- lifts the thigh forward.
 * head x+ nods down, y+ turns to her left.
 */

const mirror = ([x, y, z]: Rotation): Rotation => [x, -y, -z];
const both = (side: 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle', left: Rotation): JointPose => ({
  [`${side}L`]: left,
  [`${side}R`]: mirror(left),
});

const REST: JointPose = { ...both('shoulder', [0.05, 0, 0.12]), ...both('elbow', [-0.12, 0, 0]) };

const STANCES: Record<PoseId, JointPose> = {
  confident: {
    ...REST,
    hips: [0, 0, 0.06],
    chest: [0, 0, -0.05],
    head: [0, 0.1, -0.07],
    shoulderL: [0.1, 0, 0.55],
    elbowL: [-0.35, 0, -1.55],
    wristL: [0, 0, 0.3],
    hipL: [0.04, 0, -0.08],
    hipR: [-0.05, 0, 0.1],
    kneeR: [0.28, 0, 0],
    ankleR: [-0.2, 0, 0],
  },
  cute: {
    ...both('shoulder', [-0.25, 0, 0.1]),
    ...both('elbow', [-0.75, 0, -0.55]),
    head: [0.05, 0, 0.16],
    neck: [0, 0, 0.05],
    hipL: [-0.04, 0, -0.02],
    hipR: [0.02, 0, 0.05],
    kneeL: [0.32, 0, 0],
    ankleL: [-0.1, 0, 0],
  },
  power: {
    ...both('shoulder', [0.12, 0, 0.6]),
    ...both('elbow', [-0.3, 0, -1.6]),
    ...both('hip', [0, 0, 0.09]),
    ...both('ankle', [0, 0, -0.09]),
    head: [-0.08, 0, 0],
    chest: [-0.05, 0, 0],
  },
  playful: {
    ...REST,
    shoulderL: [0.1, 0, 0.55],
    elbowL: [-0.35, 0, -1.55],
    shoulderR: [-0.35, 0, -2.5],
    elbowR: [-0.2, 0, -1.7],
    head: [0, -0.15, 0.12],
    hips: [0, 0, -0.05],
    hipR: [-0.25, 0, -0.05],
    kneeR: [0.55, 0, 0],
    ankleR: [-0.3, 0, 0],
  },
};

const NEUTRAL: Expression = { smile: 0.55, browUp: 0, mouthOpen: 0, gazeX: 0, gazeY: 0 };

const easeInOut = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

interface PoseInput {
  readonly state: AvatarState;
  readonly style: PoseId;
  /** Seconds since this state began. */
  readonly t: number;
  /** Free-running seconds, for breathing and idle drift. */
  readonly clock: number;
  readonly reducedMotion: boolean;
}

/** Pure: same input, same frame. Easy to test and to replace with authored clips. */
export function computePose({ state, style, t, clock, reducedMotion }: PoseInput): PoseFrame {
  const motion = (v: number) => (reducedMotion ? 0 : v);
  const wave = (speed: number, phase = 0) => motion(Math.sin(clock * speed + phase));
  const stance = STANCES[style];
  const breathing: JointPose = {
    chest: [(stance.chest?.[0] ?? 0) + 0.02 * wave(1.6), 0, (stance.chest?.[2] ?? 0) + 0.015 * wave(0.7)],
    hips: [0, 0.03 * wave(0.45), (stance.hips?.[2] ?? 0) + 0.02 * wave(0.6)],
    head: [(stance.head?.[0] ?? 0) + 0.02 * wave(0.9), (stance.head?.[1] ?? 0) + 0.12 * wave(0.3), stance.head?.[2] ?? 0],
  };
  const base = { joints: { ...stance, ...breathing }, lift: 0, turn: 0, expression: NEUTRAL, prop: 'none', sparkle: false } as const;

  switch (state) {
    case 'idle':
      return { ...base, expression: { ...NEUTRAL, gazeX: 0.3 * wave(0.25) } };

    case 'greeting':
      return {
        ...base,
        joints: {
          ...base.joints,
          shoulderR: [-0.2, 0, -1.25],
          elbowR: [0, 0, -1.9 + 0.35 * wave(9)],
          wristR: [0, 0, 0.2 * wave(9, 1)],
          head: [0, -0.15, 0.14],
        },
        lift: 0.012 * Math.abs(wave(4)),
        expression: { ...NEUTRAL, smile: 1, browUp: 0.4, mouthOpen: 0.25 },
      };

    case 'exploring': {
      const s = 7;
      return {
        ...base,
        joints: {
          ...REST,
          hipL: [-0.32 * wave(s), 0, -0.02],
          hipR: [0.32 * wave(s), 0, 0.02],
          kneeL: [0.05 + 0.45 * Math.max(0, wave(s, -1)), 0, 0],
          kneeR: [0.05 + 0.45 * Math.max(0, -wave(s, -1)), 0, 0],
          shoulderL: [0.3 * wave(s), 0, 0.14],
          shoulderR: [-0.3 * wave(s), 0, -0.14],
          hips: [0, 0.08 * wave(s), 0.04 * wave(s)],
          head: [0, motion(0.45 * Math.sin(t * 1.8)), 0],
        },
        lift: 0.02 * Math.abs(wave(s)),
        expression: { ...NEUTRAL, smile: 0.7, browUp: 0.25, gazeX: motion(0.5 * Math.sin(t * 1.8)) },
      };
    }

    case 'working':
      return {
        ...base,
        joints: {
          ...base.joints,
          ...both('shoulder', [-0.6, 0, 0.18]),
          elbowL: [-1.05 + 0.06 * wave(14), 0, -0.25],
          elbowR: [-1.05 + 0.06 * wave(14, 1.7), 0, 0.25],
          ...both('wrist', [0.25, 0, 0]),
          head: [0.22, 0, 0.02],
        },
        expression: { ...NEUTRAL, smile: 0.3, browUp: -0.35, gazeY: -0.5 },
        prop: 'tablet',
      };

    case 'reading':
      return {
        ...base,
        joints: {
          ...base.joints,
          ...both('shoulder', [-0.45, 0, 0.05]),
          elbowL: [-1.3, 0, -0.45],
          elbowR: [-1.3, 0, 0.45 + motion(clock % 5 < 0.6 ? 0.4 : 0)],
          head: [0.3, 0, 0.05],
        },
        expression: { ...NEUTRAL, smile: 0.45, gazeY: -0.7 },
        prop: 'book',
      };

    case 'interacting': {
      const p = easeInOut(t / 1.6);
      return {
        ...base,
        joints: { ...base.joints, ...both('shoulder', [0, 0, 1.15]), ...both('elbow', [0, 0, 0.25]), head: [-0.1, 0, 0] },
        lift: motion(0.03 * Math.sin(p * Math.PI)),
        turn: motion(p * Math.PI * 2),
        expression: { ...NEUTRAL, smile: 1, mouthOpen: 0.3, browUp: 0.3 },
      };
    }

    case 'celebrating': {
      const hop = Math.max(0, Math.sin(t * Math.PI * 1.8));
      return {
        ...base,
        joints: {
          ...both('shoulder', [0, 0, 2.6]),
          ...both('elbow', [0, 0, -0.35 + 0.2 * wave(8)]),
          ...both('knee', [motion(0.4 * (1 - hop)), 0, 0]),
          ...both('hip', [motion(-0.2 * (1 - hop)), 0, 0.04]),
          head: [-0.15, 0, 0.1 * wave(5)],
        },
        lift: motion(0.12 * hop),
        expression: { ...NEUTRAL, smile: 1, mouthOpen: 0.55, browUp: 0.6 },
        sparkle: true,
      };
    }

    case 'notification':
      return {
        ...base,
        joints: {
          ...base.joints,
          shoulderR: [-0.3, 0, -2.25 + 0.06 * wave(6)],
          elbowR: [-0.1, 0, -0.35],
          head: [-0.05, -0.32, -0.06],
        },
        expression: { ...NEUTRAL, smile: 0.8, browUp: 0.8, mouthOpen: 0.35, gazeX: -0.6, gazeY: 0.3 },
      };

    case 'thinking':
      return {
        ...base,
        joints: {
          ...base.joints,
          shoulderR: [-0.85, 0, -0.2],
          elbowR: [-2.15, 0, 0.55],
          shoulderL: [-0.45, 0, 0.05],
          elbowL: [-1.45, 0, -0.85],
          head: [-0.06, 0.12, 0.16 + 0.04 * wave(1.2)],
        },
        expression: { ...NEUTRAL, smile: 0.35, browUp: 0.45, gazeX: 0.5, gazeY: 0.6 },
      };

    case 'listening':
      return {
        ...base,
        joints: {
          ...base.joints,
          chest: [0.1 + 0.02 * wave(1.6), 0, base.joints.chest?.[2] ?? 0],
          neck: [0.04, 0, 0],
          head: [0.06, 0.04 * wave(0.5), 0.17],
          ...both('shoulder', [-0.2, 0, 0.1]),
          ...both('elbow', [-0.55, 0, -0.35]),
        },
        expression: { ...NEUTRAL, smile: 0.7, browUp: 0.3 },
      };

    case 'talking': {
      const beat = wave(2.3);
      return {
        ...base,
        joints: {
          ...base.joints,
          head: [0.04 + 0.05 * wave(2.9), 0.06 * wave(0.7), 0.06 * wave(0.9, 1)],
          shoulderR: [-0.35 + 0.06 * beat, 0, -0.35],
          elbowR: [-1.05 + 0.18 * beat, 0, 0.3],
          wristR: [0.15 * wave(2.3, 1), 0, 0.1],
          shoulderL: [-0.12 + 0.04 * wave(1.9, 2), 0, 0.14],
          elbowL: [-0.5 + 0.1 * wave(1.9, 2), 0, -0.2],
        },
        // The world window plays no audio, so this is her mouth there. The companion overrides it with her real voice.
        expression: { ...NEUTRAL, smile: 0.75, browUp: 0.15, mouthOpen: reducedMotion ? 0.1 : 0.12 + 0.2 * Math.abs(Math.sin(clock * 7.3)) * Math.abs(Math.sin(clock * 2.1 + 1)) },
      };
    }
  }
}

/*
 * Catwalk gait. `phase` counts walk cycles (one cycle is two steps), so
 * `walkPose(0.5)` is `walkPose(0)` with the legs swapped. Hips lead the
 * forward leg, the chest answers against them, the swinging foot crosses the
 * midline so steps land on one line, and the arms swing short and close.
 * `intensity` blends from standing (0) to a full strut (1). Pure and
 * periodic, so the runway show can drive it from elapsed time.
 */
const STRUT = {
  hipSwing: 0.42,
  kneeLift: 0.62,
  cross: 0.1,
  crossSwing: 0.09,
  hipYaw: 0.16,
  hipRoll: 0.08,
  chestTwist: 0.11,
  armSwing: 0.28,
} as const;

const lerpRotation = (a: Rotation | undefined, b: Rotation, k: number): Rotation => {
  const [ax, ay, az] = a ?? ([0, 0, 0] as const);
  return [ax + (b[0] - ax) * k, ay + (b[1] - ay) * k, az + (b[2] - az) * k];
};

/** One leg's joints at cycle angle `t` (radians), written for the left side. */
function strutLeg(t: number) {
  const swing = Math.sin(t);
  const lift = Math.max(0, Math.cos(t));
  return {
    hip: [-STRUT.hipSwing * swing, 0, -STRUT.cross - STRUT.crossSwing * swing] as Rotation,
    knee: [0.06 + STRUT.kneeLift * lift, 0, 0] as Rotation,
    ankle: [0.14 * Math.sin(t + 0.9) - 0.1 * lift, 0, 0] as Rotation,
  };
}

/** Pose for a point in the walk cycle. Never mutates, always the same for the same input. */
export function walkPose(phase: number, intensity = 1): JointPose {
  const k = Math.min(1, Math.max(0, intensity));
  const t = phase * Math.PI * 2;
  const left = strutLeg(t);
  const right = strutLeg(t + Math.PI);
  const sway = Math.sin(t);
  const full: JointPose = {
    hips: [0, STRUT.hipYaw * sway, STRUT.hipRoll * sway],
    spine: [-0.02, 0, 0],
    chest: [-0.03, -STRUT.chestTwist * sway, -0.04 * sway],
    neck: [0, 0, 0],
    head: [-0.05, 0.04 * sway, 0.02 * sway],
    hipL: left.hip,
    hipR: mirror(right.hip),
    kneeL: left.knee,
    kneeR: right.knee,
    ankleL: left.ankle,
    ankleR: right.ankle,
    shoulderL: [STRUT.armSwing * sway + 0.05, 0, 0.14],
    shoulderR: [-STRUT.armSwing * sway + 0.05, 0, -0.14],
    elbowL: [-0.32 - 0.1 * Math.max(0, -sway), 0, 0],
    elbowR: [-0.32 - 0.1 * Math.max(0, sway), 0, 0],
    wristL: [0, 0, 0.1],
    wristR: [0, 0, -0.1],
  };
  const out: { -readonly [J in Joint]?: Rotation } = {};
  for (const joint of JOINTS) {
    const target = full[joint];
    if (target) out[joint] = lerpRotation(REST[joint], target, k);
  }
  return out;
}

/** Vertical bob of the pelvis in metres: two dips per cycle, one per footfall. */
export const walkBob = (phase: number, intensity = 1): number => 0.014 * Math.min(1, Math.max(0, intensity)) * Math.abs(Math.cos(phase * Math.PI * 2));