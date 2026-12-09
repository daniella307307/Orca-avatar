import { POSES } from '../customization/catalog';
import { AVATAR_STATES } from '../engine/states';
import { computePose, JOINTS } from './poses';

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
