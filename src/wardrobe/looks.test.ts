import { resolveLook, runwayLooks } from './looks';
import type { Collection, SavedOutfit } from './closetData';
import { DEFAULT_OUTFIT } from './builtins';

const saved = (id: string): SavedOutfit => ({ id, name: `Look ${id}`, outfit: DEFAULT_OUTFIT, createdAt: 0 });
const ALL = [saved('a'), saved('b'), saved('c')];
const COLLECTIONS: Collection[] = [{ id: 'k', name: 'K', outfitIds: ['c', 'a'] }];

describe('compare sides', () => {
  it('resolves the current look and a saved one', () => {
    expect(resolveLook({ kind: 'current' }, DEFAULT_OUTFIT, ALL)).toEqual({ label: 'Wearing now', outfit: DEFAULT_OUTFIT });
    expect(resolveLook({ kind: 'saved', id: 'b' }, DEFAULT_OUTFIT, ALL)?.label).toBe('Look b');
  });

  it('is null for a deleted outfit', () => {
    expect(resolveLook({ kind: 'saved', id: 'zzz' }, DEFAULT_OUTFIT, ALL)).toBeNull();
  });
});

describe('runway looks', () => {
  it('uses the chosen collection in its own order', () => {
    expect(runwayLooks(ALL, COLLECTIONS, 'k').map((o) => o.id)).toEqual(['c', 'a']);
  });

  it('falls back to every saved outfit with no collection or a deleted one', () => {
    expect(runwayLooks(ALL, COLLECTIONS, null).map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(runwayLooks(ALL, COLLECTIONS, 'gone').map((o) => o.id)).toEqual(['a', 'b', 'c']);
  });

  it('is empty when she has saved nothing', () => {
    expect(runwayLooks([], [], null)).toEqual([]);
  });
});
