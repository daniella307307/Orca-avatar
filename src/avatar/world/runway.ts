import type { PoseId } from '../customization/catalog';
import { computePose, walkBob, walkPose, type JointPose, type PoseFrame } from '../three/poses';
import type { Point } from './layout';

/**
 * The runway show as a pure state machine over elapsed time:
 *
 *   idle → walkingOut → posing → turning → walkingBack → done
 *
 * `showAt(plan, elapsed)` says where she is, which way she faces and what her
 * legs are doing. Nothing here touches React or three.js, so the whole show
 * can be unit-tested by sweeping `elapsed`.
 */
export type ShowPhase = 'idle' | 'walkingOut' | 'posing' | 'turning' | 'walkingBack' | 'done';
type ActivePhase = Exclude<ShowPhase, 'idle' | 'done'>;

export const SHOW_PHASES: readonly ActivePhase[] = ['walkingOut', 'posing', 'turning', 'walkingBack'];

export const SHOW_LABELS: Record<ShowPhase, string> = {
  idle: 'Ready',
  walkingOut: 'Walking the runway',
  posing: 'Striking a pose',
  turning: 'Turning',
  walkingBack: 'Walking back',
  done: 'Show over',
};

/** Metres per second along the catwalk, and metres covered by one full walk cycle (two steps). */
export const WALK_SPEED = 0.85;
export const STRIDE_LENGTH = 0.95;
const POSE_HOLD = 1.1;
const POSES_PER_SHOW = 3;
/** How far through the turn she changes into the next look. */
export const LOOK_SWAP_AT = 0.5;
/** Half-width of the sparkle around the swap point, as a fraction of the turn. */
const GLOW_SPAN = 0.25;
const TURN_TIME = 1.4;
/** Cycles per second of the small pivot steps while turning. */
const PIVOT_CADENCE = 0.9;
/** With reduced motion nothing moves: each phase is a held cut. */
const CUT_HOLD = 1.2;

export interface ShowPlan {
  readonly path: readonly Point[];
  readonly reducedMotion: boolean;
  readonly pathLength: number;
  readonly duration: Readonly<Record<ActivePhase, number>>;
  readonly total: number;
}

const segmentLength = ([ax, az]: Point, [bx, bz]: Point) => Math.hypot(bx - ax, bz - az);

export const pathLength = (path: readonly Point[]) => path.slice(1).reduce((sum, p, i) => sum + segmentLength(path[i] as Point, p), 0);

export function planShow(path: readonly Point[], { reducedMotion = false }: { reducedMotion?: boolean } = {}): ShowPlan {
  const length = pathLength(path);
  const walk = reducedMotion ? CUT_HOLD : length / WALK_SPEED;
  const duration = {
    walkingOut: walk,
    posing: reducedMotion ? CUT_HOLD * POSES_PER_SHOW : POSE_HOLD * POSES_PER_SHOW,
    turning: reducedMotion ? CUT_HOLD : TURN_TIME,
    walkingBack: walk,
  };
  return { path, reducedMotion, pathLength: length, duration, total: SHOW_PHASES.reduce((sum, p) => sum + duration[p], 0) };
}

/** Position and heading `distance` metres along the path (clamped to its ends). Heading 0 faces +Z. */
export function pointAlong(path: readonly Point[], distance: number): { x: number; z: number; heading: number } {
  let left = Math.max(0, distance);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const len = segmentLength(a, b);
    const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
    if (left <= len || i === path.length - 1) {
      const u = len === 0 ? 0 : Math.min(1, left / len);
      return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, heading };
    }
    left -= len;
  }
  const only = path[0] ?? ([0, 0] as const);
  return { x: only[0], z: only[1], heading: 0 };
}

export interface ShowSnapshot {
  readonly phase: ShowPhase;
  readonly elapsed: number;
  readonly x: number;
  readonly z: number;
  /** Radians about Y; 0 faces +Z, the audience. */
  readonly yaw: number;
  /** Walk-cycle position, in cycles. Meaningless when `strut` is 0. */
  readonly cycle: number;
  /** How much of a strut to show, 0 standing .. 1 full. */
  readonly strut: number;
  /** Which of the show's poses is being held while posing. */
  readonly poseIndex: number;
  /** True from the turn's swap point on: she has changed into the next look. */
  readonly nextLook: boolean;
  /** 0..1 sparkle at the swap point, peaking as she changes. Always 0 with reduced motion. */
  readonly glow: number;
}

/** The phase boundaries, as cumulative end times. */
function phaseAt(plan: ShowPlan, elapsed: number): { phase: ShowPhase; t: number; length: number } {
  if (elapsed < 0) return { phase: 'idle', t: 0, length: 0 };
  let start = 0;
  for (const phase of SHOW_PHASES) {
    const length = plan.duration[phase];
    if (elapsed < start + length) return { phase, t: elapsed - start, length };
    start += length;
  }
  return { phase: 'done', t: 0, length: 0 };
}

export function showAt(plan: ShowPlan, elapsed: number): ShowSnapshot {
  const { path, pathLength: total } = plan;
  const start = pointAlong(path, 0);
  const end = pointAlong(path, total);
  const outHeading = pointAlong(path, total - 1e-6).heading;
  const backHeading = outHeading + Math.PI;
  const { phase, t, length } = phaseAt(plan, elapsed);
  const look = lookState(plan, phase, t, length);
  const at = (p: { x: number; z: number }, yaw: number, strut: number, cycle: number, poseIndex = 0): ShowSnapshot => ({ phase, elapsed, x: p.x, z: p.z, yaw, strut, cycle, poseIndex, ...look });

  switch (phase) {
    case 'idle':
      return at(start, pointAlong(path, 0).heading, 0, 0);
    case 'walkingOut': {
      if (plan.reducedMotion) return at(end, outHeading, 0, 0);
      const d = Math.min(total, (t / length) * total);
      const p = pointAlong(path, d);
      return at(p, p.heading, 1, d / STRIDE_LENGTH);
    }
    case 'posing': {
      const poseIndex = Math.min(POSES_PER_SHOW - 1, Math.floor((t / length) * POSES_PER_SHOW));
      return at(end, outHeading, 0, 0, poseIndex);
    }
    case 'turning': {
      if (plan.reducedMotion) return at(end, backHeading, 0, 0);
      const u = smooth(t / length);
      return at(end, outHeading + Math.PI * u, 0.45, total / STRIDE_LENGTH + t * PIVOT_CADENCE);
    }
    case 'walkingBack': {
      if (plan.reducedMotion) return at(start, backHeading, 0, 0);
      const d = Math.min(total, (t / length) * total);
      const p = pointAlong(path, total - d);
      return at(p, p.heading + Math.PI, 1, (total + d) / STRIDE_LENGTH + plan.duration.turning * PIVOT_CADENCE);
    }
    case 'done':
      return at(start, backHeading, 0, 0);
  }
}

/**
 * The outfit change happens at the turn: a held cut with reduced motion,
 * otherwise halfway through the pivot with a short sparkle around it.
 * Once changed she stays in the new look for the walk back and after.
 */
function lookState(plan: ShowPlan, phase: ShowPhase, t: number, length: number): Pick<ShowSnapshot, 'nextLook' | 'glow'> {
  if (phase === 'walkingBack' || phase === 'done') return { nextLook: true, glow: 0 };
  if (phase !== 'turning') return { nextLook: false, glow: 0 };
  if (plan.reducedMotion) return { nextLook: true, glow: 0 };
  const u = t / length;
  return { nextLook: u >= LOOK_SWAP_AT, glow: Math.max(0, 1 - Math.abs(u - LOOK_SWAP_AT) / GLOW_SPAN) };
}

/**
 * Which look follows the one she is in, cycling through the list. Null when
 * there is nothing to change into. A look that is not in the list starts it.
 */
export function pickNextLook<T>(looks: readonly T[], isCurrent: (look: T) => boolean): T | null {
  const at = looks.findIndex(isCurrent);
  const next = looks[(at + 1) % looks.length];
  return next === undefined || at === (at + 1) % looks.length ? null : next;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Poses she strikes at the end of the runway: her own first, then two crowd-pleasers. */
export function poseSequence(style: PoseId): readonly PoseId[] {
  return [style, ...(['power', 'confident', 'cute'] as const).filter((p) => p !== style)].slice(0, POSES_PER_SHOW);
}

/** The pose frame for a snapshot: a strut while moving, held poses at the end, standing otherwise. */
export function showFrame(snap: ShowSnapshot, style: PoseId, clock: number, reducedMotion: boolean): PoseFrame {
  const base = computePose({ state: 'idle', style: snap.phase === 'posing' ? poseSequence(style)[snap.poseIndex] ?? style : style, t: 0, clock, reducedMotion });
  const poised = { ...base.expression, smile: 0.4, mouthOpen: 0, gazeX: 0, gazeY: 0 };
  if (snap.phase === 'posing') return { ...base, expression: { ...poised, smile: 0.75 } };
  if (snap.strut === 0) return { ...base, joints: STANDING, expression: poised };
  const joints: JointPose = walkPose(snap.cycle, snap.strut);
  return { ...base, joints, lift: walkBob(snap.cycle, snap.strut), turn: 0, expression: poised };
}

const STANDING: JointPose = walkPose(0, 0);
