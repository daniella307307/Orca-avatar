import { OUTFIT_COLORS } from '../avatar/customization/catalog';
import { DEFAULT_OUTFIT } from './builtins';
import { sameOutfit, sanitize, wear, type ItemLookup } from './resolver';
import { ITEM_ID_PATTERN, type ItemId, type LegacyOutfit, type Outfit } from './types';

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
export function outfitFromLegacyLook(look: LegacyOutfit, lookup: ItemLookup): Outfit {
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
export const cleanName = (name: unknown, fallback: string) => (typeof name === 'string' && name.trim() ? name.trim().slice(0, NAME_MAX) : fallback);

/**
 * Turns whatever was stored into a valid closet. With nothing stored (first
 * run) she keeps wearing her legacy look. Every outfit is sanitized against
 * the registry, so items that no longer exist quietly drop out.
 */
export function parseCloset(raw: unknown, legacy: LegacyOutfit | null, lookup: ItemLookup): ClosetData {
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

/** Moves to `next` as one undoable step. Null when `next` is what she already wears. */
export function step(closet: Pick<ClosetData, 'current' | 'history'>, next: Outfit): Pick<ClosetData, 'current' | 'history' | 'future'> | null {
  if (sameOutfit(closet.current, next)) return null;
  return { current: next, history: [...closet.history, closet.current].slice(-HISTORY_CAP), future: [] };
}
