import { sameOutfit, remove, sanitize, setVariant, wear, type ItemLookup } from './resolver';
import type { ItemId, Outfit, SlotId, WardrobeItem } from './types';

const make = (id: string, slot: SlotId, covers: SlotId[] = [], variants = ['a', 'b']): WardrobeItem => ({
  id: `t/${id}` as ItemId,
  name: id,
  slot,
  covers,
  categories: [],
  aesthetics: [],
  hides: [],
  asset: { kind: 'attachment', model: 'handbag' },
  variants: variants.map((v) => ({ id: v, name: v, colors: ['#ffffff'] })),
  source: 'builtin',
});

const ITEMS = [
  make('base', 'base'),
  make('hair', 'hair'),
  make('hair2', 'hair'),
  make('top', 'top'),
  make('bottom', 'bottom'),
  make('dress', 'dress', ['top', 'bottom']),
  make('jumpsuit', 'dress', ['top', 'bottom', 'legwear']),
  make('tights', 'legwear'),
  make('shoes', 'shoes'),
  make('bag', 'bag'),
  make('bodysuit', 'top', ['base']),
];
const lookup: ItemLookup = (id) => ITEMS.find((i) => i.id === id);
const piece = (name: string) => ITEMS.find((i) => i.name === name) as WardrobeItem;
const worn = (name: string, variant = 'a') => ({ item: `t/${name}` as ItemId, variant });
const DEFAULTS: Outfit = { base: worn('base'), hair: worn('hair') };
const slots = (o: Outfit) => Object.keys(o).sort();

describe('wear', () => {
  it('puts an item in its slot and keeps unrelated slots', () => {
    const out = wear({ ...DEFAULTS, shoes: worn('shoes') }, piece('bag'), 'b', lookup);
    expect(out.bag).toEqual(worn('bag', 'b'));
    expect(slots(out)).toEqual(['bag', 'base', 'hair', 'shoes']);
  });

  it('replaces the item in the same slot', () => {
    const out = wear(DEFAULTS, piece('hair2'), 'a', lookup);
    expect(out.hair?.item).toBe('t/hair2');
  });

  it('a dress clears a top and a bottom', () => {
    const out = wear({ ...DEFAULTS, top: worn('top'), bottom: worn('bottom') }, piece('dress'), 'a', lookup);
    expect(slots(out)).toEqual(['base', 'dress', 'hair']);
  });

  it('a top clears a dress (covers in the other direction)', () => {
    const out = wear({ ...DEFAULTS, dress: worn('dress') }, piece('top'), 'a', lookup);
    expect(slots(out)).toEqual(['base', 'hair', 'top']);
  });

  it('a bottom clears a dress too, and keeps a worn top out of it', () => {
    const out = wear({ ...DEFAULTS, dress: worn('dress') }, piece('bottom'), 'a', lookup);
    expect(slots(out)).toEqual(['base', 'bottom', 'hair']);
  });

  it('a jumpsuit clears legwear, and legwear clears a jumpsuit', () => {
    expect(slots(wear({ ...DEFAULTS, legwear: worn('tights') }, piece('jumpsuit'), 'a', lookup))).toEqual(['base', 'dress', 'hair']);
    expect(slots(wear({ ...DEFAULTS, dress: worn('jumpsuit') }, piece('tights'), 'a', lookup))).toEqual(['base', 'hair', 'legwear']);
  });

  it('a dress does not clear a dress-compatible slot like legwear', () => {
    const out = wear({ ...DEFAULTS, legwear: worn('tights') }, piece('dress'), 'a', lookup);
    expect(slots(out)).toEqual(['base', 'dress', 'hair', 'legwear']);
  });

  it('swapping one dress for another leaves one dress', () => {
    const out = wear({ ...DEFAULTS, dress: worn('dress') }, piece('jumpsuit'), 'a', lookup);
    expect(out.dress?.item).toBe('t/jumpsuit');
  });

  it('never clears a required slot through a cover', () => {
    const out = wear(DEFAULTS, piece('bodysuit'), 'a', lookup);
    expect(out.base).toEqual(worn('base'));
    expect(out.top?.item).toBe('t/bodysuit');
  });

  it('drops a worn item the lookup no longer knows when its slot is taken', () => {
    const out = wear({ ...DEFAULTS, top: { item: 't/ghost' as ItemId, variant: 'a' } }, piece('top'), 'a', lookup);
    expect(out.top?.item).toBe('t/top');
  });

  it('falls back to the first variant when the variant is unknown', () => {
    expect(wear(DEFAULTS, piece('bag'), 'nope', lookup).bag?.variant).toBe('a');
  });

  it('does not mutate its input', () => {
    const before = { ...DEFAULTS, top: worn('top') };
    const snapshot = JSON.stringify(before);
    wear(before, piece('dress'), 'a', lookup);
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe('remove', () => {
  it('takes off an optional slot', () => {
    expect(slots(remove({ ...DEFAULTS, bag: worn('bag') }, 'bag'))).toEqual(['base', 'hair']);
  });

  it('is a no-op for required slots and empty slots', () => {
    expect(remove(DEFAULTS, 'base')).toBe(DEFAULTS);
    expect(remove(DEFAULTS, 'hair')).toBe(DEFAULTS);
    expect(remove(DEFAULTS, 'bag')).toBe(DEFAULTS);
  });
});

describe('setVariant', () => {
  it('changes the colourway of the worn item only', () => {
    const out = setVariant({ ...DEFAULTS, bag: worn('bag') }, 'bag', 'b', lookup);
    expect(out.bag).toEqual(worn('bag', 'b'));
  });

  it('ignores unknown variants, empty slots and no-change', () => {
    const o = { ...DEFAULTS, bag: worn('bag') };
    expect(setVariant(o, 'bag', 'zzz', lookup)).toBe(o);
    expect(setVariant(o, 'shoes', 'a', lookup)).toBe(o);
    expect(setVariant(o, 'bag', 'a', lookup)).toBe(o);
  });
});

describe('sanitize', () => {
  it('keeps a valid outfit as it is', () => {
    const o = { ...DEFAULTS, dress: worn('dress', 'b'), shoes: worn('shoes') };
    expect(sameOutfit(sanitize(o, lookup, DEFAULTS), o)).toBe(true);
  });

  it('drops unknown items, unknown variants and items in the wrong slot', () => {
    const out = sanitize(
      { ...DEFAULTS, bag: { item: 't/ghost', variant: 'a' }, shoes: worn('shoes', 'zzz'), top: worn('bottom') },
      lookup,
      DEFAULTS,
    );
    expect(slots(out)).toEqual(['base', 'hair']);
  });

  it('refills required slots from the defaults', () => {
    expect(sanitize({}, lookup, DEFAULTS)).toEqual(DEFAULTS);
    expect(sanitize({ base: { item: 't/ghost', variant: 'a' } }, lookup, DEFAULTS).base).toEqual(worn('base'));
  });

  it('resolves clashes that a hand-edited outfit slipped in', () => {
    const out = sanitize({ ...DEFAULTS, top: worn('top'), dress: worn('dress') }, lookup, DEFAULTS);
    expect(out.top).toBeUndefined();
    expect(out.dress?.item).toBe('t/dress');
  });

  it('survives garbage', () => {
    for (const junk of [null, undefined, 4, 'x', [], { top: 4 }, { top: null }, { top: { item: 4, variant: 'a' } }]) {
      expect(sanitize(junk, lookup, DEFAULTS)).toEqual(DEFAULTS);
    }
  });
});

describe('sameOutfit', () => {
  it('ignores key order and compares item and variant', () => {
    expect(sameOutfit({ base: worn('base'), hair: worn('hair') }, { hair: worn('hair'), base: worn('base') })).toBe(true);
    expect(sameOutfit(DEFAULTS, { ...DEFAULTS, bag: worn('bag') })).toBe(false);
    expect(sameOutfit({ ...DEFAULTS, bag: worn('bag') }, { ...DEFAULTS, bag: worn('bag', 'b') })).toBe(false);
  });
});
