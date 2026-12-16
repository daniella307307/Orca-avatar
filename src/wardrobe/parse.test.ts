import { parseItem } from './parse';
import { BUILTIN_ITEMS, DEFAULT_OUTFIT } from './builtins';
import { getItem } from './registry';

const valid = {
  id: 'test/plain-tee',
  name: 'Plain tee',
  slot: 'top',
  categories: ['casual'],
  aesthetics: ['minimalist'],
  hides: ['chest', 'belly'],
  asset: { kind: 'generated', recipe: { shape: 'shell', regions: ['chest', 'belly'] } },
  variants: [{ id: 'white', name: 'White', colors: ['#ffffff'] }],
};

describe('parseItem', () => {
  it('accepts a well-formed private item', () => {
    const item = parseItem(valid);
    expect(item?.id).toBe('test/plain-tee');
    expect(item?.source).toBe('private');
    expect(item?.covers).toEqual([]);
  });

  it.each([
    ['bad id', { ...valid, id: 'Plain Tee' }],
    ['unknown slot', { ...valid, slot: 'cape' }],
    ['unknown category', { ...valid, categories: ['capes'] }],
    ['no categories', { ...valid, categories: [] }],
    ['no variants', { ...valid, variants: [] }],
    ['bad colour', { ...valid, variants: [{ id: 'x', name: 'X', colors: ['pink'] }] }],
    ['code-only asset kind', { ...valid, asset: { kind: 'builtin', part: 'onepiece' } }],
    ['not an object', 'tee'],
  ])('rejects %s', (_label, raw) => {
    expect(parseItem(raw)).toBeNull();
  });
});

describe('parseItem face layers', () => {
  const lips = { ...valid, id: 'test/lips', slot: 'makeup-lips', categories: ['makeup'], hides: [], asset: { kind: 'face-layer', layer: { area: 'lips', opacity: 0.8 } } };

  it('accepts a face layer', () => {
    expect(parseItem(lips)?.asset).toEqual({ kind: 'face-layer', layer: { area: 'lips', opacity: 0.8 } });
  });

  it.each([
    ['unknown area', { area: 'nose', opacity: 0.5 }],
    ['opacity above 1', { area: 'lips', opacity: 1.5 }],
    ['opacity missing', { area: 'lips' }],
  ])('rejects %s', (_, layer) => {
    expect(parseItem({ ...lips, asset: { kind: 'face-layer', layer } })).toBeNull();
  });
});

describe('registry', () => {
  it('has unique built-in ids', () => {
    expect(new Set(BUILTIN_ITEMS.map((i) => i.id)).size).toBe(BUILTIN_ITEMS.length);
  });

  it('default outfit only references real items and variants, in their own slots', () => {
    for (const [slot, worn] of Object.entries(DEFAULT_OUTFIT)) {
      const item = getItem(worn.item);
      expect(item, worn.item).toBeDefined();
      expect(item?.slot).toBe(slot);
      expect(item?.variants.some((v) => v.id === worn.variant)).toBe(true);
    }
  });
});
