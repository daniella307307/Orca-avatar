// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS, DEFAULT_OUTFIT } from '../../../src/wardrobe/builtins';
import { parseCloset } from '../../../src/wardrobe/closetData';
import type { Outfit, WardrobeItem } from '../../../src/wardrobe/types';
import { CLOSET_KEY, createWardrobeEditor } from './wardrobe';

const MUSE = 'orca.muse.v1';
const ACTIVITY = 'orca.activity.v1';

const stored = (state: object, version = 1) => JSON.stringify({ state, version });
const handbag: Outfit = { bag: { item: 'builtin/mini-handbag', variant: 'default' } };
const whiteTee: WardrobeItem = { ...BUILTIN_ITEMS.find((i) => i.id === 'builtin/stand-in-dress')!, id: 'test/white-tee', name: 'White tee', slot: 'top', covers: [] };

function setup(values: Record<string, string> = {}, items: readonly WardrobeItem[] = BUILTIN_ITEMS) {
  const store = new Map(Object.entries(values));
  const writes: string[] = [];
  const editor = createWardrobeEditor({
    items,
    read: (key) => store.get(key) ?? null,
    write: (key, value) => {
      writes.push(key);
      store.set(key, value);
    },
  });
  const closet = () => parseCloset(JSON.parse(store.get(CLOSET_KEY) ?? 'null')?.state, null, (id) => items.find((i) => i.id === id));
  return { editor, store, writes, closet };
}

describe('try_item', () => {
  it('puts a known item on as one undoable step, and names what she wears in slot order without the base layer', () => {
    const { editor, closet, writes } = setup();
    expect(editor.tryItem('mini handbag')).toEqual({ ok: true, item: 'Mini handbag', changed: true, wearing: ['Ruffle dress', 'Platform heels', 'Mini handbag', 'Scorpio pendant', 'Side ponytail'] });
    expect(writes).toEqual([CLOSET_KEY]);
    expect(closet().current.bag).toEqual({ item: 'builtin/mini-handbag', variant: 'default' });
    expect(closet().history).toEqual([DEFAULT_OUTFIT]);
  });

  it('reports a change that was made even when the Stylist count cannot be saved', () => {
    const items = BUILTIN_ITEMS;
    const store = new Map([[MUSE, stored({ lookChanges: 2 })]]);
    const editor = createWardrobeEditor({
      items,
      read: (key) => store.get(key) ?? null,
      write: (key, value) => {
        if (key === MUSE) throw new Error('disk full');
        store.set(key, value);
      },
    });
    expect(editor.tryItem('mini handbag')).toMatchObject({ ok: true, changed: true });
    expect(parseCloset(JSON.parse(store.get(CLOSET_KEY)!).state, null, (id) => items.find((i) => i.id === id)).current.bag?.item).toBe('builtin/mini-handbag');
  });

  it('leaves what is already worn alone and writes nothing', () => {
    const { editor, writes } = setup();
    expect(editor.tryItem('ruffle dress')).toMatchObject({ ok: true, item: 'Ruffle dress', changed: false });
    expect(writes).toEqual([]);
  });

  it('takes off the pieces the new item clashes with', () => {
    const { editor, closet } = setup({}, [...BUILTIN_ITEMS, whiteTee]);
    expect(editor.tryItem('White tee')).toMatchObject({ ok: true, changed: true });
    expect(closet().current.dress).toBeUndefined();
    expect(closet().current.top?.item).toBe('test/white-tee');
  });

  it('keeps every other field of the stored closet, and the saved outfits', () => {
    const saved = [{ id: 's1', name: 'Picnic', outfit: DEFAULT_OUTFIT, createdAt: 3 }];
    const { editor, store } = setup({ [CLOSET_KEY]: stored({ current: DEFAULT_OUTFIT, history: [], future: [], saved, collections: [], favourites: ['builtin/star-halo'] }) });
    editor.tryItem('Mini handbag');
    const state = JSON.parse(store.get(CLOSET_KEY)!).state;
    expect(state.saved).toEqual(saved);
    expect(state.favourites).toEqual(['builtin/star-halo']);
  });

  it('counts the change toward the Stylist milestone, only when a count is stored', () => {
    const counted = setup({ [MUSE]: stored({ lookChanges: 2, dock: 'left' }, 2) });
    counted.editor.tryItem('Mini handbag');
    expect(JSON.parse(counted.store.get(MUSE)!)).toEqual({ state: { lookChanges: 3, dock: 'left' }, version: 2 });
    const unstored = setup();
    unstored.editor.tryItem('Mini handbag');
    expect(unstored.store.has(MUSE)).toBe(false);
  });

  it('lists the names she could pick when nothing matches, and nothing else about the wardrobe', () => {
    const result = setup().editor.tryItem('Pink cardigan');
    if (result.ok || result.error !== 'not-found') throw new Error('expected not-found');
    expect(result.items).toContain('Mini handbag');
    expect(result.items).not.toContain('Base layer');
    expect(JSON.stringify(result)).not.toMatch(/builtin\/|#[0-9a-f]{6}/);
  });

  it('asks which one when a phrase names several', () => {
    expect(setup().editor.tryItem('star')).toEqual({ ok: false, error: 'ambiguous', candidates: ['Star cuffs', 'Star halo'] });
  });

  it('refuses a locked item and says which milestone opens it', () => {
    const { editor, writes } = setup();
    expect(editor.tryItem('Gold hoops')).toEqual({ ok: false, error: 'locked', item: 'Gold hoops', milestone: 'Stylist' });
    expect(writes).toEqual([]);
  });

  it('wears an item once its milestone is reached, by Muse preferences or by history', () => {
    const stylist = setup({ [MUSE]: stored({ lookChanges: 5 }, 2) });
    expect(stylist.editor.tryItem('Gold hoops')).toMatchObject({ ok: true, changed: true });
    const explorer = setup({ [ACTIVITY]: stored({ modulesVisited: ['a', 'b', 'c', 'd'], daysActive: [], interactions: [] }, 0) });
    expect(explorer.editor.tryItem('Cat-eye sunglasses')).toMatchObject({ ok: true, changed: true });
  });

  it('reads a damaged closet as the default outfit and writes a valid one over it', () => {
    const { editor, closet } = setup({ [CLOSET_KEY]: '{not json' });
    expect(editor.tryItem('Mini handbag')).toMatchObject({ ok: true, changed: true });
    expect(closet().current).toEqual({ ...DEFAULT_OUTFIT, ...handbag });
  });
});

describe('wear_saved_outfit', () => {
  const saved = [
    { id: 'a1', name: 'Picnic', outfit: { ...DEFAULT_OUTFIT, ...handbag }, createdAt: 1 },
    { id: 'b2', name: 'Picnic in the rain', outfit: DEFAULT_OUTFIT, createdAt: 2 },
    { id: 'c3', name: 'Gala', outfit: { ...DEFAULT_OUTFIT, shoes: { item: 'builtin/stand-in-shoes', variant: 'plum' }, hat: { item: 'gone/hat', variant: 'x' } }, createdAt: 3 },
  ];
  const closetValue = stored({ current: DEFAULT_OUTFIT, history: [], future: [], saved, collections: [], favourites: [] });

  it('wears a saved outfit by name as one undoable step', () => {
    const { editor, closet } = setup({ [CLOSET_KEY]: closetValue });
    expect(editor.wearSaved('gala')).toEqual({ ok: true, outfit: 'Gala', changed: true, wearing: ['Ruffle dress', 'Platform heels', 'Scorpio pendant', 'Side ponytail'] });
    expect(closet().current.shoes?.variant).toBe('plum');
    expect(closet().current.hat).toBeUndefined();
    expect(closet().history).toEqual([DEFAULT_OUTFIT]);
  });

  it('prefers the exact name over a longer one, and takes an id', () => {
    const { editor } = setup({ [CLOSET_KEY]: closetValue });
    expect(editor.wearSaved('Picnic')).toMatchObject({ ok: true, outfit: 'Picnic' });
    expect(editor.wearSaved('b2')).toMatchObject({ ok: true, outfit: 'Picnic in the rain' });
  });

  it('says it changed nothing when she already wears it', () => {
    const { editor, writes } = setup({ [CLOSET_KEY]: closetValue });
    expect(editor.wearSaved('Picnic in the rain')).toMatchObject({ ok: true, changed: false });
    expect(writes).toEqual([]);
  });

  it('lists the outfit names when none matches, or when several do', () => {
    const { editor, writes } = setup({ [CLOSET_KEY]: closetValue });
    expect(editor.wearSaved('Wedding')).toEqual({ ok: false, error: 'not-found', outfits: ['Picnic', 'Picnic in the rain', 'Gala'] });
    expect(editor.wearSaved('Picnic in the snow')).toMatchObject({ ok: false, error: 'not-found' });
    expect(writes).toEqual([]);
    const twins = setup({ [CLOSET_KEY]: stored({ saved: [saved[1], { ...saved[2], name: 'Rain day' }, { ...saved[0], id: 'z', name: 'Rain walk' }] }) });
    expect(twins.editor.wearSaved('rain')).toEqual({ ok: false, error: 'ambiguous', candidates: ['Picnic in the rain', 'Rain day', 'Rain walk'] });
  });

  it('has no outfits to wear before any window wrote a closet', () => {
    expect(setup().editor.wearSaved('Picnic')).toEqual({ ok: false, error: 'not-found', outfits: [] });
  });

  it('counts the change toward the Stylist milestone', () => {
    const { editor, store } = setup({ [CLOSET_KEY]: closetValue, [MUSE]: stored({ lookChanges: 0 }, 2) });
    editor.wearSaved('Gala');
    expect(JSON.parse(store.get(MUSE)!).state.lookChanges).toBe(1);
  });
});
