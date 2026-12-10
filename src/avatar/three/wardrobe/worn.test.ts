import { DEFAULT_OUTFIT } from '../../../wardrobe/registry';
import { parseItem } from '../../../wardrobe/parse';
import type { Outfit, WardrobeItem } from '../../../wardrobe/types';
import { paintLayersOf } from './makeup';
import { hiddenRegions, resolveWorn } from './worn';

const ids = (outfit: Outfit) => resolveWorn(outfit).map((w) => w.item.id);

describe('resolveWorn', () => {
  it('draws the default outfit in slot order', () => {
    expect(ids(DEFAULT_OUTFIT)).toEqual(['builtin/base-innerwear', 'builtin/stand-in-dress', 'builtin/stand-in-shoes', 'builtin/scorpio-pendant', 'builtin/stand-in-hair']);
  });

  it('keeps the base layer and hair when the outfit omits them', () => {
    expect(ids({ shoes: DEFAULT_OUTFIT.shoes! })).toEqual(['builtin/base-innerwear', 'builtin/stand-in-shoes', 'builtin/stand-in-hair']);
  });

  it('removing the dress leaves the base layer', () => {
    const { dress: _dress, ...rest } = DEFAULT_OUTFIT;
    expect(ids(rest)).toContain('builtin/base-innerwear');
    expect(ids(rest)).not.toContain('builtin/stand-in-dress');
  });

  it('skips unknown items and falls back to the first variant', () => {
    const worn = resolveWorn({ ...DEFAULT_OUTFIT, shoes: { item: 'nope/missing', variant: 'x' }, dress: { item: 'builtin/stand-in-dress', variant: 'no-such' } });
    expect(worn.map((w) => w.item.id)).not.toContain('nope/missing');
    expect(worn.find((w) => w.item.slot === 'dress')?.variant.id).toBe(worn.find((w) => w.item.slot === 'dress')?.item.variants[0]?.id);
  });
});

describe('hiddenRegions', () => {
  it('unions the hides of every worn item', () => {
    const regions = hiddenRegions(resolveWorn(DEFAULT_OUTFIT));
    for (const w of resolveWorn(DEFAULT_OUTFIT)) for (const r of w.item.hides) expect(regions.has(r)).toBe(true);
  });
});

describe('paintLayersOf', () => {
  const lips: WardrobeItem = parseItem({
    id: 'test/lips', name: 'Lips', slot: 'makeup-lips', categories: ['makeup'], aesthetics: ['minimalist'], hides: [],
    asset: { kind: 'face-layer', layer: { area: 'lips', opacity: 0.7 } },
    variants: [{ id: 'rose', name: 'Rose', colors: ['#c04070'] }],
  })!;

  it('turns face-layer items into coloured paint layers and ignores the rest', () => {
    const worn = [...resolveWorn(DEFAULT_OUTFIT), { item: lips, variant: lips.variants[0]! }];
    expect(paintLayersOf(worn)).toEqual([{ area: 'lips', opacity: 0.7, color: '#c04070' }]);
  });
});
