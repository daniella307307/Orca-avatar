import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useMusePreferences } from '../avatar/customization/preferences';
import { jsonStorage, shareStore } from '../platform/storage';
import { DEFAULT_OUTFIT } from './builtins';
import { cleanName, HISTORY_CAP, parseCloset, step, type ClosetData } from './closetData';

function nextName(taken: readonly { readonly name: string }[], stem: string): string {
  const names = new Set(taken.map((entry) => entry.name));
  let n = taken.length + 1;
  while (names.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}
import { getItem } from './registry';
import { remove, sanitize, setVariant, wear } from './resolver';
import type { ItemId, Outfit, SlotId } from './types';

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

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const toggle = <T,>(list: readonly T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** Moves to `next` as one undoable step, and counts toward the "Stylist" milestone. */
function commit(s: ClosetData, next: Outfit): Partial<ClosetData> {
  const moved = step(s, next);
  if (!moved) return {};
  useMusePreferences.setState((p) => ({ lookChanges: p.lookChanges + 1 }));
  return moved;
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
        set((s) => ({ saved: [...s.saved, { id, name: cleanName(name, nextName(s.saved, 'Look')), outfit: s.current, createdAt: Date.now() }] }));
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
        set((s) => ({ collections: [...s.collections, { id, name: cleanName(name, nextName(s.collections, 'Collection')), outfitIds: [] }] }));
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
        const closet = parseCloset(persisted, legacyOutfit, getItem);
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
