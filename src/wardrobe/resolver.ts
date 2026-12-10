import { DEFAULT_OUTFIT } from './registry';
import { REQUIRED_SLOTS, SLOTS, type ItemId, type Outfit, type SlotId, type WardrobeItem } from './types';

/** Looks an item up by id. The registry's `getItem` in the app, a fixture in tests. */
export type ItemLookup = (id: ItemId) => WardrobeItem | undefined;

const isRequired = (slot: SlotId) => REQUIRED_SLOTS.includes(slot);

/** Every slot an item occupies: its own plus the ones it covers. */
export const occupiedSlots = (item: Pick<WardrobeItem, 'slot' | 'covers'>): ReadonlySet<SlotId> => new Set([item.slot, ...item.covers]);

/**
 * Puts `item` on. Whatever was worn in any slot the new item occupies, or that
 * itself occupies a slot the new item occupies, comes off. So a dress clears a
 * top and a bottom, and a top clears a dress. Required slots are only ever
 * replaced by an item of their own slot, never cleared by a cover.
 * An unknown variant falls back to the item's first.
 */
export function wear(outfit: Outfit, item: WardrobeItem, variantId: string, lookup: ItemLookup): Outfit {
  const taking = occupiedSlots(item);
  const next: Partial<Record<SlotId, Outfit[SlotId]>> = {};
  for (const slot of SLOTS) {
    const worn = outfit[slot];
    if (!worn) continue;
    if (slot !== item.slot && isRequired(slot)) {
      next[slot] = worn;
      continue;
    }
    const wornItem = lookup(worn.item);
    const clash = taking.has(slot) || (wornItem !== undefined && [...occupiedSlots(wornItem)].some((s) => taking.has(s)));
    if (!clash) next[slot] = worn;
  }
  const variant = item.variants.find((v) => v.id === variantId) ?? item.variants[0];
  if (variant) next[item.slot] = { item: item.id, variant: variant.id };
  return next;
}

/** Takes off whatever is worn in `slot`. Required slots stay put. */
export function remove(outfit: Outfit, slot: SlotId): Outfit {
  if (isRequired(slot) || !outfit[slot]) return outfit;
  const { [slot]: _gone, ...rest } = outfit;
  return rest;
}

/** Switches the colourway of the item worn in `slot`. Unknown variants and empty slots change nothing. */
export function setVariant(outfit: Outfit, slot: SlotId, variantId: string, lookup: ItemLookup): Outfit {
  const worn = outfit[slot];
  const item = worn && lookup(worn.item);
  if (!worn || !item || worn.variant === variantId || !item.variants.some((v) => v.id === variantId)) return outfit;
  return { ...outfit, [slot]: { item: worn.item, variant: variantId } };
}

/**
 * Makes any stored or imported outfit wearable: drops unknown items, items
 * filed under the wrong slot and unknown variants, resolves clashes by
 * re-wearing each item in `SLOTS` order, and refills required slots from `defaults`.
 */
export function sanitize(outfit: unknown, lookup: ItemLookup, defaults: Outfit = DEFAULT_OUTFIT): Outfit {
  const raw = (typeof outfit === 'object' && outfit !== null ? outfit : {}) as Record<string, unknown>;
  let out: Outfit = {};
  for (const slot of SLOTS) {
    const entry = raw[slot];
    if (typeof entry !== 'object' || entry === null) continue;
    const { item: id, variant } = entry as { item?: unknown; variant?: unknown };
    if (typeof id !== 'string' || typeof variant !== 'string') continue;
    const item = lookup(id as ItemId);
    if (!item || item.slot !== slot || !item.variants.some((v) => v.id === variant)) continue;
    out = wear(out, item, variant, lookup);
  }
  for (const slot of REQUIRED_SLOTS) {
    const fallback = defaults[slot];
    if (!out[slot] && fallback) out = { ...out, [slot]: fallback };
  }
  return out;
}

/** Same pieces in the same colours. Key order never matters. */
export function sameOutfit(a: Outfit, b: Outfit): boolean {
  return SLOTS.every((slot) => a[slot]?.item === b[slot]?.item && a[slot]?.variant === b[slot]?.variant);
}
