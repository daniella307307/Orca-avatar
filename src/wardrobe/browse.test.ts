import { availableCategories, canRemove, filterItems, itemGlyph, NO_FILTER, slotLabel } from './browse';
import { BUILTIN_ITEMS } from './registry';
import { CATEGORIES } from './types';

const items = BUILTIN_ITEMS;
const names = (list: readonly { name: string }[]) => list.map((i) => i.name);

describe('browse filters', () => {
  it('lists only categories that have items, in catalogue order', () => {
    const cats = availableCategories(items);
    expect(cats).toContain('jewelry');
    expect(cats).not.toContain('swimwear');
    expect(cats).toEqual(CATEGORIES.filter((c) => cats.includes(c)));
  });

  it('filters by category', () => {
    expect(names(filterItems(items, { ...NO_FILTER, category: 'jewelry' }, []))).toEqual(['Scorpio pendant', 'Gold hoops', 'Star cuffs']);
  });

  it('matches any selected aesthetic', () => {
    const out = names(filterItems(items, { ...NO_FILTER, aesthetics: ['y2k', 'old-money'] }, []));
    expect(out).toEqual(expect.arrayContaining(['Star cuffs', 'Gold hoops', 'Mini handbag', 'Cat-eye sunglasses']));
    expect(out).not.toContain('Ruffle dress');
  });

  it('searches names and slot labels, ignoring case and padding', () => {
    expect(names(filterItems(items, { ...NO_FILTER, query: '  HOOP ' }, []))).toEqual(['Gold hoops']);
    expect(names(filterItems(items, { ...NO_FILTER, query: 'earrings' }, []))).toEqual(['Gold hoops']);
  });

  it('shows favourites only', () => {
    expect(names(filterItems(items, { ...NO_FILTER, category: 'favourites' }, ['builtin/star-halo']))).toEqual(['Star halo']);
    expect(filterItems(items, { ...NO_FILTER, category: 'favourites' }, [])).toEqual([]);
  });

  it('combines filters and orders by slot then name', () => {
    expect(names(filterItems(items, { category: 'jewelry', aesthetics: ['elegant'], query: '' }, []))).toEqual(['Scorpio pendant']);
    const all = filterItems(items, NO_FILTER, []);
    expect(all[0]?.slot).toBe('base');
  });
});

describe('labels and glyphs', () => {
  it('names slots and picks a glyph for every item', () => {
    expect(slotLabel('hair-accessory')).toBe('Hair accessory');
    expect(slotLabel('makeup-lips')).toBe('Lips');
    for (const i of items) expect(itemGlyph(i).length).toBeGreaterThan(0);
  });

  it('never offers to remove a required slot', () => {
    expect(canRemove('base')).toBe(false);
    expect(canRemove('hair')).toBe(false);
    expect(canRemove('bag')).toBe(true);
  });
});
