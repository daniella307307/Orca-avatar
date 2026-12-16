import { useMusePreferences } from '../avatar/customization/preferences';
import { useCloset } from './closet';
import { DEFAULT_OUTFIT } from './builtins';
import { HISTORY_CAP, outfitFromLegacyLook, parseCloset } from './closetData';
import { getItem } from './registry';

const closet = () => useCloset.getState();
const LEGACY_DEFAULT = { outfitColor: '#6d1a30', jewelry: ['scorpio-pendant'], accessory: 'none' };
const fresh = () => useCloset.setState({ current: DEFAULT_OUTFIT, history: [], future: [], saved: [], collections: [], favourites: [] });

beforeEach(() => {
  fresh();
  useMusePreferences.setState({ lookChanges: 0 });
});

describe('wearing', () => {
  it('wears an item immediately and removes it again', () => {
    closet().wear('builtin/mini-handbag');
    expect(closet().current.bag).toEqual({ item: 'builtin/mini-handbag', variant: 'default' });
    closet().remove('bag');
    expect(closet().current.bag).toBeUndefined();
  });

  it('never empties required slots', () => {
    closet().remove('base');
    closet().remove('hair');
    expect(closet().current.base).toBeDefined();
    expect(closet().current.hair).toBeDefined();
  });

  it('changes a worn item’s colourway', () => {
    closet().setVariant('dress', 'lavender');
    expect(closet().current.dress?.variant).toBe('lavender');
  });

  it('ignores unknown items and changes that change nothing', () => {
    closet().wear('builtin/nope' as never);
    closet().remove('bag');
    closet().setVariant('dress', 'burgundy');
    expect(closet().history).toEqual([]);
  });

  it('counts every real change toward the Stylist milestone, and nothing else', () => {
    closet().wear('builtin/mini-handbag');
    closet().remove('bag');
    closet().remove('bag');
    closet().undo();
    expect(useMusePreferences.getState().lookChanges).toBe(2);
  });
});

describe('undo and redo', () => {
  it('returns to previous outfits and forward again', () => {
    closet().wear('builtin/mini-handbag');
    closet().wear('builtin/gold-hoops');
    closet().undo();
    expect(closet().current.earrings).toBeUndefined();
    expect(closet().current.bag).toBeDefined();
    closet().undo();
    expect(closet().current).toEqual(DEFAULT_OUTFIT);
    closet().undo();
    expect(closet().current).toEqual(DEFAULT_OUTFIT);
    closet().redo();
    closet().redo();
    expect(closet().current.earrings).toBeDefined();
    closet().redo();
    expect(closet().future).toEqual([]);
  });

  it('a new change forgets the undone future', () => {
    closet().wear('builtin/mini-handbag');
    closet().undo();
    closet().wear('builtin/star-halo');
    expect(closet().future).toEqual([]);
  });

  it('caps history at 50 steps', () => {
    for (let i = 0; i < HISTORY_CAP + 10; i++) closet().wear('builtin/stand-in-dress', i % 2 ? 'lavender' : 'plum');
    expect(closet().history).toHaveLength(HISTORY_CAP);
  });
});

describe('saved outfits and collections', () => {
  it('saves, renames, applies and deletes an outfit', () => {
    closet().wear('builtin/mini-handbag');
    const id = closet().saveOutfit('  Brunch  ');
    expect(closet().saved[0]).toMatchObject({ id, name: 'Brunch' });
    closet().remove('bag');
    closet().applySaved(id);
    expect(closet().current.bag).toBeDefined();
    closet().undo();
    expect(closet().current.bag).toBeUndefined();
    closet().renameOutfit(id, 'Brunch 2');
    expect(closet().saved[0]?.name).toBe('Brunch 2');
    closet().renameOutfit(id, '   ');
    expect(closet().saved[0]?.name).toBe('Brunch 2');
    closet().deleteOutfit(id);
    expect(closet().saved).toEqual([]);
  });

  it('names an unnamed outfit', () => {
    closet().saveOutfit('');
    expect(closet().saved[0]?.name).toBe('Look 1');
  });

  it('never gives a new outfit or collection the name of one that is left', () => {
    closet().saveOutfit('');
    closet().saveOutfit('');
    closet().deleteOutfit(closet().saved[0]!.id);
    closet().saveOutfit('');
    expect(closet().saved.map((o) => o.name)).toEqual(['Look 2', 'Look 3']);
    const first = closet().createCollection('');
    closet().createCollection('');
    closet().deleteCollection(first);
    closet().createCollection('');
    expect(closet().collections.map((c) => c.name)).toEqual(['Collection 2', 'Collection 3']);
  });

  it('builds collections of saved outfits without duplicates or strangers', () => {
    const a = closet().saveOutfit('A');
    const b = closet().saveOutfit('B');
    const c = closet().createCollection('Summer');
    closet().addToCollection(c, a);
    closet().addToCollection(c, a);
    closet().addToCollection(c, b);
    closet().addToCollection(c, 'ghost');
    expect(closet().collections[0]?.outfitIds).toEqual([a, b]);
    closet().removeFromCollection(c, a);
    expect(closet().collections[0]?.outfitIds).toEqual([b]);
    closet().renameCollection(c, 'Winter');
    expect(closet().collections[0]?.name).toBe('Winter');
    closet().deleteOutfit(b);
    expect(closet().collections[0]?.outfitIds).toEqual([]);
    closet().deleteCollection(c);
    expect(closet().collections).toEqual([]);
  });

  it('toggles favourites', () => {
    closet().toggleFavourite('builtin/gold-hoops');
    expect(closet().favourites).toEqual(['builtin/gold-hoops']);
    closet().toggleFavourite('builtin/gold-hoops');
    expect(closet().favourites).toEqual([]);
  });
});

describe('persistence and migration', () => {
  it('round-trips through JSON', () => {
    closet().wear('builtin/mini-handbag');
    const id = closet().saveOutfit('Keep');
    closet().createCollection('Set');
    closet().addToCollection(closet().collections[0]?.id ?? '', id);
    closet().toggleFavourite('builtin/star-halo');
    const { current, history, future, saved, collections, favourites } = closet();
    const back = parseCloset(JSON.parse(JSON.stringify({ current, history, future, saved, collections, favourites })), null, getItem);
    expect(back).toEqual({ current, history, future, saved, collections, favourites });
  });

  it('first run keeps the look she had before the closet existed', () => {
    const { current } = parseCloset(undefined, { outfitColor: '#c3a8f0', jewelry: ['gold-hoops', 'star-cuffs'], accessory: 'handbag' }, getItem);
    expect(current.dress).toEqual({ item: 'builtin/stand-in-dress', variant: 'lavender' });
    expect(current.shoes).toEqual({ item: 'builtin/stand-in-shoes', variant: 'lavender' });
    expect(current.earrings?.item).toBe('builtin/gold-hoops');
    expect(current.bracelet?.item).toBe('builtin/star-cuffs');
    expect(current.bag?.item).toBe('builtin/mini-handbag');
    expect(current.necklace).toBeUndefined();
    expect(current.base).toBeDefined();
    expect(current.hair).toBeDefined();
  });

  it('the default legacy look, or none at all, is exactly the default outfit', () => {
    expect(outfitFromLegacyLook(LEGACY_DEFAULT, getItem)).toEqual(DEFAULT_OUTFIT);
    expect(parseCloset(undefined, null, getItem).current).toEqual(DEFAULT_OUTFIT);
  });

  it('maps sunglasses and the halo, and falls back to burgundy for a strange colour', () => {
    const sun = outfitFromLegacyLook({ ...LEGACY_DEFAULT, accessory: 'sunglasses', outfitColor: '#123456' }, getItem);
    expect(sun.eyewear?.item).toBe('builtin/cat-eye-sunglasses');
    expect(sun.dress?.variant).toBe('burgundy');
    expect(outfitFromLegacyLook({ ...LEGACY_DEFAULT, accessory: 'star-halo' }, getItem)['hair-accessory']?.item).toBe('builtin/star-halo');
  });

  it('reads the v0 shape that held only `current`', () => {
    const back = parseCloset({ current: { ...DEFAULT_OUTFIT, bag: { item: 'builtin/mini-handbag', variant: 'default' } } }, null, getItem);
    expect(back.current.bag).toBeDefined();
    expect(back.saved).toEqual([]);
  });

  it('sanitizes on load: unknown items and variants vanish, required slots refill, junk is ignored', () => {
    const back = parseCloset(
      {
        current: { dress: { item: 'gone/dress', variant: 'x' }, shoes: { item: 'builtin/stand-in-shoes', variant: 'nope' } },
        history: [{ bag: { item: 'gone/bag', variant: 'x' } }, 7],
        saved: [{ id: 's1', name: 'Old', outfit: { bag: { item: 'gone/bag', variant: 'x' } }, createdAt: 5 }, { id: 4 }, null],
        collections: [{ id: 'c1', name: 'C', outfitIds: ['s1', 'ghost', 's1'] }],
        favourites: ['builtin/star-halo', 'NOT AN ID', 4, 'builtin/star-halo'],
      },
      null,
      getItem,
    );
    expect(Object.keys(back.current).sort()).toEqual(['base', 'hair']);
    expect(back.history.every((o) => o.base && o.hair)).toBe(true);
    expect(back.saved).toHaveLength(1);
    expect(back.collections[0]?.outfitIds).toEqual(['s1']);
    expect(back.favourites).toEqual(['builtin/star-halo']);
  });

  it('adopts the legacy hand-off once: saves the closet, then clears it from preferences', async () => {
    useCloset.persist.clearStorage();
    useMusePreferences.setState({ legacyOutfit: { outfitColor: '#a8d2f5', jewelry: [], accessory: 'handbag' } });
    await useCloset.persist.rehydrate();
    await Promise.resolve();
    expect(closet().current.dress?.variant).toBe('baby-blue');
    expect(useMusePreferences.getState().legacyOutfit).toBeNull();
    const stored = JSON.parse(localStorage.getItem('orca.closet.v1')!).state;
    expect(stored.current.bag.item).toBe('builtin/mini-handbag');
  });

  it('survives total garbage', () => {
    for (const junk of [null, 5, 'x', [], { saved: 'no', collections: 3, history: {} }]) {
      expect(parseCloset(junk, null, getItem).current.base).toBeDefined();
    }
  });
});
