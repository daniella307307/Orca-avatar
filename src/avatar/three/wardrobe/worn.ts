import { DEFAULT_OUTFIT } from '../../../wardrobe/builtins';
import { getItem } from '../../../wardrobe/registry';
import { REQUIRED_SLOTS, SLOTS, type BodyRegion, type Outfit, type Variant, type WardrobeItem } from '../../../wardrobe/types';

/** One worn item with its variant resolved. */
export interface Worn {
  readonly item: WardrobeItem;
  readonly variant: Variant;
}

/**
 * Resolves an outfit to the items to draw, in slot order. Unknown items are
 * skipped, an unknown variant falls back to the item's first, and the required
 * slots (base layer, hair) fall back to the defaults so she is never bare.
 */
export function resolveWorn(outfit: Outfit): Worn[] {
  const out: Worn[] = [];
  const seen = new Set<string>();
  for (const slot of SLOTS) {
    const entry = outfit[slot] ?? (REQUIRED_SLOTS.includes(slot) ? DEFAULT_OUTFIT[slot] : undefined);
    if (!entry) continue;
    const item = getItem(entry.item);
    if (!item || seen.has(item.id)) continue;
    const variant = item.variants.find((v) => v.id === entry.variant) ?? item.variants[0];
    if (!variant) continue;
    seen.add(item.id);
    out.push({ item, variant });
  }
  return out;
}

/** The union of every worn item's `hides`. */
export function hiddenRegions(worn: readonly Worn[]): Set<BodyRegion> {
  const out = new Set<BodyRegion>();
  for (const w of worn) for (const r of w.item.hides) out.add(r);
  return out;
}
