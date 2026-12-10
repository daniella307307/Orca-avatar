import { buildRigid } from './rigid';
import { RIGID_KINDS } from './recipe';

describe('buildRigid', () => {
  it.each(RIGID_KINDS)('%s has mounted parts with finite, plausible numbers', (kind) => {
    const mounts = buildRigid(kind, 1);
    expect(mounts.length).toBeGreaterThan(0);
    for (const m of mounts) {
      expect(m.parts.length).toBeGreaterThan(0);
      for (const part of m.parts) {
        for (const v of [...part.position, ...(part.rotation ?? []), ...(part.scale ?? [])]) expect(Number.isFinite(v)).toBe(true);
        // Everything stays within a metre of its bone.
        expect(Math.hypot(...part.position)).toBeLessThan(1);
      }
    }
  });

  it('scales mounts by the size multiplier', () => {
    expect(buildRigid('beret', 2)[0]!.scale).toBe(2);
    expect(buildRigid('beret', 1)[0]!.scale).toBe(1);
  });

  it('puts head items on the head and hand items on a hand or arm bone', () => {
    for (const kind of ['beret', 'cap', 'bow', 'headband', 'round-glasses', 'studs'] as const) expect(buildRigid(kind, 1)[0]!.bone).toBe('head');
    expect(buildRigid('watch', 1)[0]!.bone).toBe('leftHand');
    expect(buildRigid('bangle', 1).map((m) => m.bone).sort()).toEqual(['leftHand', 'rightHand']);
  });
});
