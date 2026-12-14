import { POSES } from '../customization/catalog';
import { AVATAR_STATES } from '../engine/states';
import { computePose, JOINTS, type Joint } from './poses';

describe('computePose', () => {
  it.each(AVATAR_STATES)('produces finite rotations for %s in every stance', (state) => {
    for (const { id } of POSES) {
      const frame = computePose({ state, style: id, t: 0.7, clock: 12.3, reducedMotion: false });
      for (const joint of JOINTS) {
        for (const v of frame.joints[joint] ?? [0, 0, 0]) expect(Number.isFinite(v)).toBe(true);
      }
      expect(Number.isFinite(frame.lift) && Number.isFinite(frame.turn)).toBe(true);
    }
  });

  /** The largest motion of each joint in the American Academy of Orthopaedic Surgeons' average adult ranges, in degrees. */
  const LARGEST_MOTION = { cervicalRotation: 60, trunkFlexion: 80, shoulderFlexion: 180, elbowFlexion: 150, wristFlexion: 80, hipFlexion: 120, kneeFlexion: 135, anklePlantarFlexion: 50 };

  const REACH_DEGREES: Readonly<Record<Joint, number>> = {
    // The hips bone carries her whole body, so it only sways.
    hips: 10,
    spine: LARGEST_MOTION.trunkFlexion / 2,
    chest: LARGEST_MOTION.trunkFlexion / 2,
    neck: LARGEST_MOTION.cervicalRotation / 2,
    head: LARGEST_MOTION.cervicalRotation / 2,
    shoulderL: LARGEST_MOTION.shoulderFlexion,
    shoulderR: LARGEST_MOTION.shoulderFlexion,
    elbowL: LARGEST_MOTION.elbowFlexion,
    elbowR: LARGEST_MOTION.elbowFlexion,
    wristL: LARGEST_MOTION.wristFlexion,
    wristR: LARGEST_MOTION.wristFlexion,
    hipL: LARGEST_MOTION.hipFlexion,
    hipR: LARGEST_MOTION.hipFlexion,
    kneeL: LARGEST_MOTION.kneeFlexion,
    kneeR: LARGEST_MOTION.kneeFlexion,
    ankleL: LARGEST_MOTION.anklePlantarFlexion,
    ankleR: LARGEST_MOTION.anklePlantarFlexion,
  };

  it.each(AVATAR_STATES)('keeps every joint of %s within what a body can do', (state) => {
    for (const { id } of POSES) {
      for (let clock = 0; clock < 8; clock += 0.25) {
        for (const t of [0, 0.4, 0.8, 1.2, 1.6]) {
          const { joints } = computePose({ state, style: id, t, clock, reducedMotion: false });
          for (const joint of JOINTS) {
            const furthest = Math.max(...(joints[joint] ?? [0, 0, 0]).map(Math.abs));
            expect((furthest * 180) / Math.PI, `${joint} in ${id}`).toBeLessThanOrEqual(REACH_DEGREES[joint]);
          }
        }
      }
    }
  });

  it('leans her in and raises her brows while she listens', () => {
    const idle = computePose({ state: 'idle', style: 'cute', t: 0, clock: 0, reducedMotion: false });
    const listening = computePose({ state: 'listening', style: 'cute', t: 0, clock: 0, reducedMotion: false });
    expect(listening.joints.chest![0]).toBeGreaterThan(idle.joints.chest![0]);
    expect(listening.expression.browUp).toBeGreaterThan(idle.expression.browUp);
    expect(listening.expression.mouthOpen).toBe(0);
  });

  it('moves her mouth while she talks, and keeps it gentle under reduced motion', () => {
    const mouth = (clock: number, reducedMotion: boolean) => computePose({ state: 'talking', style: 'cute', t: 0, clock, reducedMotion }).expression.mouthOpen;
    const open = [0.1, 0.5, 0.9, 1.3, 1.7, 2.1].map((c) => mouth(c, false));
    expect(Math.max(...open) - Math.min(...open)).toBeGreaterThan(0.05);
    expect(Math.max(...open)).toBeLessThanOrEqual(0.5);
    expect(mouth(0.2, true)).toBe(mouth(5, true));
  });

  it('removes travel, spins and oscillation under reduced motion', () => {
    for (const state of AVATAR_STATES) {
      const a = computePose({ state, style: 'confident', t: 0.5, clock: 1, reducedMotion: true });
      const b = computePose({ state, style: 'confident', t: 0.5, clock: 9, reducedMotion: true });
      expect(a.lift).toBe(0);
      expect(a.turn).toBe(0);
      expect(a.joints).toEqual(b.joints);
    }
  });

  it('shows a prop only for the matching activity', () => {
    const prop = (state: (typeof AVATAR_STATES)[number]) => computePose({ state, style: 'cute', t: 0, clock: 0, reducedMotion: false }).prop;
    expect(prop('reading')).toBe('book');
    expect(prop('working')).toBe('tablet');
    expect(prop('idle')).toBe('none');
  });
});
