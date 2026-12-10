import { POSES } from '../customization/catalog';
import { JOINTS, walkBob, walkPose } from '../three/poses';
import { RUNWAY, type Point } from './layout';
import { LOOK_SWAP_AT, pathLength, pickNextLook, planShow, pointAlong, poseSequence, SHOW_PHASES, showAt, showFrame, STRIDE_LENGTH, WALK_SPEED, type ShowPhase } from './runway';

const STRAIGHT = RUNWAY.path;
const L_SHAPE: readonly Point[] = [[0, 0], [0, 2], [1.5, 2]];
const sweep = (total: number, dt = 0.05) => Array.from({ length: Math.ceil(total / dt) + 20 }, (_, i) => -0.2 + i * dt);

describe('runway show state machine', () => {
  const plan = planShow(STRAIGHT);

  it('runs idle, walking out, posing, turning, walking back, done, in that order and no other', () => {
    const seen: ShowPhase[] = [];
    for (const t of sweep(plan.total)) {
      const { phase } = showAt(plan, t);
      if (seen[seen.length - 1] !== phase) seen.push(phase);
    }
    expect(seen).toEqual(['idle', ...SHOW_PHASES, 'done']);
  });

  it('walks at a catwalk pace: the planned time is the path length over the speed', () => {
    expect(plan.duration.walkingOut).toBeCloseTo(pathLength(STRAIGHT) / WALK_SPEED, 6);
    expect(plan.duration.walkingBack).toBeCloseTo(plan.duration.walkingOut, 6);
    expect(plan.total).toBeGreaterThan(8);
    expect(plan.total).toBeLessThan(20);
  });

  it('starts and ends on her mark, and reaches the end of the runway between', () => {
    const [mx, mz] = RUNWAY.mark;
    const first = showAt(plan, 0);
    expect([first.x, first.z]).toEqual([mx, mz]);
    const end = pointAlong(STRAIGHT, pathLength(STRAIGHT));
    const posing = showAt(plan, plan.duration.walkingOut + 0.1);
    expect(posing.phase).toBe('posing');
    expect(posing.x).toBeCloseTo(end.x, 6);
    expect(posing.z).toBeCloseTo(end.z, 6);
    const last = showAt(plan, plan.total - 1e-6);
    expect(last.x).toBeCloseTo(mx, 3);
    expect(last.z).toBeCloseTo(mz, 3);
    expect(showAt(plan, plan.total + 5).phase).toBe('done');
  });

  it('never moves faster than the walking speed, and never teleports', () => {
    const dt = 0.02;
    let prev = showAt(plan, 0);
    for (let t = dt; t < plan.total; t += dt) {
      const now = showAt(plan, t);
      expect(Math.hypot(now.x - prev.x, now.z - prev.z)).toBeLessThanOrEqual(WALK_SPEED * dt * 1.001);
      prev = now;
    }
  });

  it('faces the audience walking out, turns smoothly through half a circle, and walks back facing away', () => {
    expect(showAt(plan, 0.5).yaw).toBeCloseTo(0, 6);
    const turnStart = plan.duration.walkingOut + plan.duration.posing;
    let last = -1;
    for (let u = 0; u <= 1; u += 0.05) {
      const yaw = showAt(plan, turnStart + u * plan.duration.turning * 0.999).yaw;
      expect(yaw).toBeGreaterThanOrEqual(last);
      last = yaw;
    }
    expect(last).toBeCloseTo(Math.PI, 1);
    expect(showAt(plan, turnStart + plan.duration.turning + 0.5).yaw).toBeCloseTo(Math.PI, 6);
  });

  it('keeps the legs only when she is walking or pivoting', () => {
    expect(showAt(plan, plan.duration.walkingOut / 2).strut).toBe(1);
    expect(showAt(plan, plan.duration.walkingOut + 0.2).strut).toBe(0);
    const turning = showAt(plan, plan.duration.walkingOut + plan.duration.posing + 0.3);
    expect(turning.strut).toBeGreaterThan(0);
    expect(turning.strut).toBeLessThan(1);
  });

  it('follows a bent path and turns to face along each leg', () => {
    const bent = planShow(L_SHAPE);
    expect(bent.pathLength).toBeCloseTo(3.5, 6);
    expect(showAt(bent, 0.2).yaw).toBeCloseTo(0, 6);
    const late = showAt(bent, bent.duration.walkingOut - 0.2);
    expect(late.yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(late.z).toBeCloseTo(2, 6);
  });

  it('holds three different poses at the end', () => {
    const seen = new Set<number>();
    for (let t = plan.duration.walkingOut; t < plan.duration.walkingOut + plan.duration.posing; t += 0.1) seen.add(showAt(plan, t).poseIndex);
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });
});

describe('runway show with reduced motion', () => {
  const plan = planShow(STRAIGHT, { reducedMotion: true });

  it('cuts between her mark and the end of the runway and never walks', () => {
    const places = new Set<string>();
    for (const t of sweep(plan.total)) {
      const s = showAt(plan, t);
      expect(s.strut).toBe(0);
      places.add(`${s.x.toFixed(3)},${s.z.toFixed(3)}`);
    }
    expect(places.size).toBe(2);
  });

  it('still goes through every phase and finishes', () => {
    const seen: ShowPhase[] = [];
    for (const t of sweep(plan.total)) {
      const { phase } = showAt(plan, t);
      if (seen[seen.length - 1] !== phase) seen.push(phase);
    }
    expect(seen).toEqual(['idle', ...SHOW_PHASES, 'done']);
  });
});

describe('pose sequence', () => {
  it('starts with her own pose, never repeats, and does not unlock locked poses', () => {
    for (const { id } of POSES) {
      const seq = poseSequence(id);
      expect(seq[0]).toBe(id);
      expect(new Set(seq).size).toBe(seq.length);
      if (id !== 'playful') expect(seq).not.toContain('playful');
    }
  });
});

describe('walkPose', () => {
  const angles = (pose: ReturnType<typeof walkPose>) => JOINTS.flatMap((j) => [...(pose[j] ?? [0, 0, 0])]);

  it('stays bounded and finite over many cycles at every intensity', () => {
    for (const intensity of [0, 0.2, 0.45, 1]) {
      for (let phase = -2; phase <= 6; phase += 0.05) {
        for (const a of angles(walkPose(phase, intensity))) {
          expect(Number.isFinite(a)).toBe(true);
          expect(Math.abs(a)).toBeLessThanOrEqual(1.1);
        }
        const bob = walkBob(phase, intensity);
        expect(bob).toBeGreaterThanOrEqual(0);
        expect(bob).toBeLessThanOrEqual(0.02);
      }
    }
  });

  it('repeats every cycle and swaps legs every half cycle', () => {
    for (const phase of [0, 0.13, 0.4, 0.77]) {
      const a = walkPose(phase);
      const b = walkPose(phase + 1);
      angles(a).forEach((v, i) => expect(v).toBeCloseTo(angles(b)[i] ?? NaN, 9));
      const swapped = walkPose(phase + 0.5);
      expect(a.hipL?.[0]).toBeCloseTo(swapped.hipR?.[0] ?? NaN, 9);
      expect(a.kneeL?.[0]).toBeCloseTo(swapped.kneeR?.[0] ?? NaN, 9);
      expect(a.shoulderL?.[0]).toBeCloseTo(swapped.shoulderR?.[0] ?? NaN, 9);
    }
  });

  it('crosses the swinging foot over the midline (a catwalk line, not a march)', () => {
    // Left leg forward at a quarter cycle: its hip adducts (negative z) more than it does at rest.
    expect(walkPose(0.25).hipL?.[2]).toBeLessThan(-0.15);
    expect(walkPose(0.25).hipR?.[2]).toBeGreaterThan(-0.02);
  });

  it('is exactly the standing rest pose at zero intensity, whatever the phase', () => {
    expect(walkPose(0.3, 0)).toEqual(walkPose(0.9, 0));
  });

  it('is within one stride of its path length per cycle', () => {
    expect(STRIDE_LENGTH).toBeGreaterThan(0.6);
    expect(STRIDE_LENGTH).toBeLessThan(1.3);
  });
});

describe('showFrame', () => {
  const plan = planShow(STRAIGHT);

  it('produces bounded joint rotations for every moment of every pose style', () => {
    for (const { id } of POSES) {
      for (const t of sweep(plan.total, 0.1)) {
        const frame = showFrame(showAt(plan, t), id, t, false);
        for (const j of JOINTS) for (const a of frame.joints[j] ?? [0, 0, 0]) expect(Math.abs(a)).toBeLessThanOrEqual(2.9);
        expect(frame.lift).toBeLessThanOrEqual(0.05);
        expect(frame.lift).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('next look', () => {
  const turnStart = (p: ReturnType<typeof planShow>) => p.duration.walkingOut + p.duration.posing;

  it('changes exactly once, at the turn, and stays changed to the end', () => {
    const plan = planShow(STRAIGHT);
    const flips: number[] = [];
    let prev = false;
    for (const t of sweep(plan.total, 0.02)) {
      const { nextLook, phase } = showAt(plan, t);
      if (nextLook !== prev) flips.push(t);
      if (phase === 'idle' || phase === 'walkingOut' || phase === 'posing') expect(nextLook).toBe(false);
      if (phase === 'walkingBack' || phase === 'done') expect(nextLook).toBe(true);
      prev = nextLook;
    }
    expect(flips).toHaveLength(1);
    const swap = turnStart(plan) + plan.duration.turning * LOOK_SWAP_AT;
    expect(flips[0]).toBeGreaterThanOrEqual(swap - 0.03);
    expect(flips[0]).toBeLessThanOrEqual(swap + 0.03);
    expect(showAt(plan, plan.total + 3).nextLook).toBe(true);
  });

  it('sparkles around the swap and nowhere else', () => {
    const plan = planShow(STRAIGHT);
    const swap = turnStart(plan) + plan.duration.turning * LOOK_SWAP_AT;
    expect(showAt(plan, swap).glow).toBeCloseTo(1, 6);
    expect(showAt(plan, turnStart(plan) - 0.1).glow).toBe(0);
    expect(showAt(plan, plan.total - 0.1).glow).toBe(0);
    for (const t of sweep(plan.total)) {
      const g = showAt(plan, t).glow;
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
    }
  });

  it('with reduced motion switches instantly at the start of the turn and never sparkles', () => {
    const plan = planShow(STRAIGHT, { reducedMotion: true });
    expect(showAt(plan, turnStart(plan) - 0.01).nextLook).toBe(false);
    expect(showAt(plan, turnStart(plan) + 0.01).nextLook).toBe(true);
    for (const t of sweep(plan.total)) expect(showAt(plan, t).glow).toBe(0);
  });

  it('picks the next look in order, wrapping, and starts the list when she wears none of them', () => {
    const looks = ['a', 'b', 'c'];
    expect(pickNextLook(looks, (l) => l === 'a')).toBe('b');
    expect(pickNextLook(looks, (l) => l === 'c')).toBe('a');
    expect(pickNextLook(looks, (l) => l === 'zzz')).toBe('a');
  });

  it('has nothing to change into with no looks, or only the one she wears', () => {
    expect(pickNextLook([], () => true)).toBeNull();
    expect(pickNextLook(['a'], (l) => l === 'a')).toBeNull();
    expect(pickNextLook(['a'], () => false)).toBe('a');
  });
});
