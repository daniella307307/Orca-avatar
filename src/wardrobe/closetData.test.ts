import { DEFAULT_OUTFIT } from './builtins';
import { HISTORY_CAP, step } from './closetData';
import type { Outfit } from './types';

const withBag: Outfit = { ...DEFAULT_OUTFIT, bag: { item: 'builtin/mini-handbag', variant: 'default' } };

describe('step', () => {
  it('moves to the new outfit, remembers the old one and clears redo', () => {
    expect(step({ current: DEFAULT_OUTFIT, history: [] }, withBag)).toEqual({ current: withBag, history: [DEFAULT_OUTFIT], future: [] });
  });

  it('does nothing when she already wears it', () => {
    expect(step({ current: withBag, history: [] }, { ...withBag })).toBeNull();
  });

  it('keeps only the last HISTORY_CAP steps', () => {
    const history = Array.from({ length: HISTORY_CAP }, () => ({}) as Outfit);
    const moved = step({ current: DEFAULT_OUTFIT, history }, withBag);
    expect(moved?.history).toHaveLength(HISTORY_CAP);
    expect(moved?.history.at(-1)).toBe(DEFAULT_OUTFIT);
  });
});
