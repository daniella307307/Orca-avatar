import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { OUTFIT_COLORS } from '../avatar/customization/catalog';
import { useMusePreferences, type LegacyOutfit } from '../avatar/customization/preferences';
import { jsonStorage, shareStore } from '../platform/storage';
import { DEFAULT_OUTFIT, getItem } from './registry';
import { remove, sameOutfit, sanitize, setVariant, wear, type ItemLookup } from './resolver';
import { ITEM_ID_PATTERN, type ItemId, type Outfit, type SlotId } from './types';

/** How many steps back "undo" can go. */
export const HISTORY_CAP = 50;
const NAME_MAX = 40;

export interface SavedOutfit {
  readonly id: string;
  readonly name: string;
  readonly outfit: Outfit;
  readonly createdAt: number;
}

export interface Collection {
  readonly id: string;
  readonly name: string;
  /** Ids of saved outfits, in show order. */
  readonly outfitIds: readonly string[];
}

/** Everything the closet remembers. */
export interface ClosetData {
  /** What she wears now. The renderer reads this. */
  current: Outfit;
  /** Outfits she wore before, oldest first. */
  history: Outfit[];
  /** Outfits undone, most recently undone last. */
  future: Outfit[];
  saved: SavedOutfit[];
  collections: Collection[];
  favourites: ItemId[];
}

export interface ClosetActions {
  /** Replaces the whole outfit (sanitized) as one undoable step. */
  setCurrent(outfit: Outfit): void;
  wear(item: ItemId, variant?: string): void;
  remove(slot: SlotId): void;
  setVariant(slot: SlotId, variant: string): void;
  undo(): void;
  redo(): void;
  saveOutfit(name: string): string;
  renameOutfit(id: string, name: string): void;
  deleteOutfit(id: string): void;
  applySaved(id: string): void;
  createCollection(name: string): string;
  renameCollection(id: string, name: string): void;
  deleteCollection(id: string): void;
  addToCollection(collectionId: string, outfitId: string): void;
  removeFromCollection(collectionId: string, outfitId: string): void;
  toggleFavourite(item: ItemId): void;
}

export type ClosetState = ClosetData & ClosetActions;

const LEGACY_JEWELRY: Record<string, ItemId> = {
  'scorpio-pendant': 'builtin/scorpio-pendant',
  'gold-hoops': 'builtin/gold-hoops',
  'star-cuffs': 'builtin/star-cuffs',
};
const LEGACY_ACCESSORY: Record<string, ItemId> = {
  handbag: 'builtin/mini-handbag',
  sunglasses: 'builtin/cat-eye-sunglasses',
  'star-halo': 'builtin/star-halo',
};

/**
 * The look she wore before the closet existed (`orca.muse.v1`), as an outfit:
 * the outfit colour picks the colourway of the stand-in dress and shoes, and
 * jewelry and the accessory map to the built-in pieces of the same name.
 */
export function outfitFromLegacyLook(look: LegacyOutfit, lookup: ItemLookup = getItem): Outfit {
  const colour = OUTFIT_COLORS.find((c) => c.hex === look.outfitColor)?.id ?? 'burgundy';
  const picks: [ItemId, string][] = [
    ['builtin/stand-in-dress', colour],
    ['builtin/stand-in-shoes', colour],
    ...[...(look.jewelry ?? ['scorpio-pendant']), look.accessory ?? 'none'].flatMap((id): [ItemId, string][] => {
      const item = LEGACY_JEWELRY[id] ?? LEGACY_ACCESSORY[id];
      return item ? [[item, 'default']] : [];
    }),
  ];
  let outfit: Outfit = sanitize({}, lookup);
  for (const [id, variant] of picks) {
    const item = lookup(id);
    if (item) outfit = wear(outfit, item, variant, lookup);
  }
  return outfit;
}

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const cleanName = (name: unknown, fallback: string) => (typeof name === 'string' && name.trim() ? name.trim().slice(0, NAME_MAX) : fallback);

/**
 * Turns whatever was stored into a valid closet. With nothing stored (first
 * run) she keeps wearing her legacy look. Every outfit is sanitized against
 * the registry, so items that no longer exist quietly drop out.
 */
export function parseCloset(raw: unknown, legacy: LegacyOutfit | null, lookup: ItemLookup = getItem): ClosetData {
  const r = asRecord(raw);
  const clean = (o: unknown) => sanitize(o, lookup);
  const saved: SavedOutfit[] = [];
  for (const e of asArray(r.saved).map(asRecord)) {
    if (typeof e.id !== 'string' || saved.some((s) => s.id === e.id)) continue;
    saved.push({ id: e.id, name: cleanName(e.name, 'Untitled look'), outfit: clean(e.outfit), createdAt: typeof e.createdAt === 'number' ? e.createdAt : 0 });
  }
  const collections: Collection[] = [];
  for (const e of asArray(r.collections).map(asRecord)) {
    if (typeof e.id !== 'string' || collections.some((c) => c.id === e.id)) continue;
    const ids = asArray(e.outfitIds).filter((id): id is string => typeof id === 'string' && saved.some((s) => s.id === id));
    collections.push({ id: e.id, name: cleanName(e.name, 'Untitled collection'), outfitIds: [...new Set(ids)] });
  }
  return {
    current: 'current' in r ? clean(r.current) : legacy ? outfitFromLegacyLook(legacy, lookup) : DEFAULT_OUTFIT,
    history: asArray(r.history).map(clean).slice(-HISTORY_CAP),
    future: asArray(r.future).map(clean).slice(-HISTORY_CAP),
    saved,
    collections,
    favourites: [...new Set(asArray(r.favourites).filter((f): f is ItemId => typeof f === 'string' && ITEM_ID_PATTERN.test(f)))],
  };
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const toggle = <T,>(list: readonly T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** Moves to `next` as one undoable step, and counts toward the "Stylist" milestone. */
function commit(s: ClosetData, next: Outfit): Partial<ClosetData> {
  if (sameOutfit(s.current, next)) return {};
  useMusePreferences.setState((p) => ({ lookChanges: p.lookChanges + 1 }));
  return { current: next, history: [...s.history, s.current].slice(-HISTORY_CAP), future: [] };
}

export const useCloset = shareStore(create<ClosetState>()(
  persist(
    (set, get) => ({
      current: DEFAULT_OUTFIT,
      history: [],
      future: [],
      saved: [],
      collections: [],
      favourites: [],

      setCurrent: (outfit) => set((s) => commit(s, sanitize(outfit, getItem))),
      wear: (id, variant) =>
        set((s) => {
          const item = getItem(id);
          return item ? commit(s, wear(s.current, item, variant ?? item.variants[0]?.id ?? 'default', getItem)) : {};
        }),
      remove: (slot) => set((s) => commit(s, remove(s.current, slot))),
      setVariant: (slot, variant) => set((s) => commit(s, setVariant(s.current, slot, variant, getItem))),

      undo: () =>
        set((s) => {
          const previous = s.history[s.history.length - 1];
          return previous ? { current: previous, history: s.history.slice(0, -1), future: [...s.future, s.current] } : {};
        }),
      redo: () =>
        set((s) => {
          const next = s.future[s.future.length - 1];
          return next ? { current: next, future: s.future.slice(0, -1), history: [...s.history, s.current].slice(-HISTORY_CAP) } : {};
        }),

      saveOutfit: (name) => {
        const id = newId();
        set((s) => ({ saved: [...s.saved, { id, name: cleanName(name, `Look ${s.saved.length + 1}`), outfit: s.current, createdAt: Date.now() }] }));
        return id;
      },
      renameOutfit: (id, name) => set((s) => ({ saved: s.saved.map((o) => (o.id === id ? { ...o, name: cleanName(name, o.name) } : o)) })),
      deleteOutfit: (id) =>
        set((s) => ({
          saved: s.saved.filter((o) => o.id !== id),
          collections: s.collections.map((c) => ({ ...c, outfitIds: c.outfitIds.filter((o) => o !== id) })),
        })),
      applySaved: (id) => {
        const found = get().saved.find((o) => o.id === id);
        if (found) set((s) => commit(s, sanitize(found.outfit, getItem)));
      },

      createCollection: (name) => {
        const id = newId();
        set((s) => ({ collections: [...s.collections, { id, name: cleanName(name, `Collection ${s.collections.length + 1}`), outfitIds: [] }] }));
        return id;
      },
      renameCollection: (id, name) => set((s) => ({ collections: s.collections.map((c) => (c.id === id ? { ...c, name: cleanName(name, c.name) } : c)) })),
      deleteCollection: (id) => set((s) => ({ collections: s.collections.filter((c) => c.id !== id) })),
      addToCollection: (collectionId, outfitId) =>
        set((s) =>
          s.saved.some((o) => o.id === outfitId)
            ? { collections: s.collections.map((c) => (c.id === collectionId && !c.outfitIds.includes(outfitId) ? { ...c, outfitIds: [...c.outfitIds, outfitId] } : c)) }
            : {},
        ),
      removeFromCollection: (collectionId, outfitId) =>
        set((s) => ({ collections: s.collections.map((c) => (c.id === collectionId ? { ...c, outfitIds: c.outfitIds.filter((o) => o !== outfitId) } : c)) })),

      toggleFavourite: (item) => set((s) => ({ favourites: toggle(s.favourites, item) })),
    }),
    {
      name: 'orca.closet.v1',
      version: 1,
      storage: jsonStorage,
      partialize: ({ current, history, future, saved, collections, favourites }) => ({ current, history, future, saved, collections, favourites }),
      // v0 stored only `current`; parseCloset reads both shapes.
      migrate: (persisted) => persisted,
      merge: (persisted, state) => {
        const { legacyOutfit } = useMusePreferences.getState();
        const closet = parseCloset(persisted, legacyOutfit);
        if (legacyOutfit) queueMicrotask(adoptLegacyOutfit);
        return { ...state, ...closet };
      },
    },
  ),
));

/** Saves the closet built from the legacy look, then drops the hand-off so it is adopted once. */
function adoptLegacyOutfit() {
  useCloset.setState((s) => s);
  useMusePreferences.setState({ legacyOutfit: null });
}
