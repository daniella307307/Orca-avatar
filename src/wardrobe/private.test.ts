import { parseItem } from './parse';
import { DEFAULT_OUTFIT } from './builtins';
import { getItem } from './registry';
import { wear } from './resolver';
import { AESTHETICS, CATEGORIES, REQUIRED_SLOTS, SLOTS, type ItemId, type WardrobeItem } from './types';

/**
 * Checks every file in the gitignored wardrobe-private/items/ folder. A fresh
 * clone has none, so this passes with zero files and CI stays green. Nothing
 * from the private folder is copied into the repo: failures name only the file.
 */
const files = import.meta.glob<unknown>('/wardrobe-private/items/*.json', { eager: true, import: 'default' });
const entries = Object.entries(files);
const HEX = /^#[0-9a-f]{6}$/i;

const parsed = entries.map(([path, raw]) => ({ path, item: parseItem(raw) }));
const items = parsed.flatMap((p) => (p.item ? [p.item] : []));
const lookup = (id: ItemId): WardrobeItem | undefined => getItem(id) ?? items.find((i) => i.id === id);

describe('private wardrobe files', () => {
  it('has no malformed file', () => {
    expect(parsed.filter((p) => !p.item).map((p) => p.path)).toEqual([]);
  });

  it('gives every item a unique id', () => {
    const seen = new Set<string>();
    const dupes = items.filter((i) => seen.size === seen.add(i.id).size).map((i) => i.id);
    expect(dupes).toEqual([]);
  });

  it('uses only known slots, categories and aesthetics, and at least one category', () => {
    for (const item of items) {
      expect(SLOTS, item.id).toContain(item.slot);
      expect(item.categories.length, item.id).toBeGreaterThan(0);
      for (const c of item.categories) expect(CATEGORIES, item.id).toContain(c);
      for (const a of item.aesthetics) expect(AESTHETICS, item.id).toContain(a);
      for (const s of item.covers) expect(SLOTS, item.id).toContain(s);
    }
  });

  it('gives every item valid colourways', () => {
    for (const item of items) {
      expect(item.variants.length, item.id).toBeGreaterThan(0);
      expect(new Set(item.variants.map((v) => v.id)).size, `${item.id} variant ids`).toBe(item.variants.length);
      for (const v of item.variants) for (const c of v.colors) expect(c, `${item.id}/${v.id}`).toMatch(HEX);
    }
  });

  it('makes whole-body items a dress that covers top and bottom', () => {
    for (const item of items.filter((i) => i.slot === 'dress')) {
      expect(item.covers, item.id).toEqual(expect.arrayContaining(['top', 'bottom']));
    }
  });

  it('wears every item onto the default outfit, in every colourway', () => {
    for (const item of items) {
      for (const v of item.variants) {
        const out = wear(DEFAULT_OUTFIT, item, v.id, lookup);
        expect(out[item.slot], `${item.id}/${v.id}`).toEqual({ item: item.id, variant: v.id });
        for (const slot of REQUIRED_SLOTS) expect(out[slot], `${item.id} keeps ${slot}`).toBeDefined();
        for (const covered of item.covers) expect(out[covered], `${item.id} clears ${covered}`).toBeUndefined();
      }
    }
  });
});
