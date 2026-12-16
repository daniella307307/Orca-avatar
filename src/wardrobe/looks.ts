import { getItem } from './registry';
import type { ItemLookup } from './resolver';
import type { Collection, SavedOutfit } from './closetData';
import type { Outfit } from './types';

/** One side of a compare: what she wears right now, or a saved outfit. */
export type LookRef = { readonly kind: 'current' } | { readonly kind: 'saved'; readonly id: string };

export interface ResolvedLook {
  readonly label: string;
  readonly outfit: Outfit;
}

/** The label and outfit for a side, or null when that saved outfit no longer exists. */
export function resolveLook(ref: LookRef, current: Outfit, saved: readonly SavedOutfit[]): ResolvedLook | null {
  if (ref.kind === 'current') return { label: 'Wearing now', outfit: current };
  const found = saved.find((o) => o.id === ref.id);
  return found ? { label: found.name, outfit: found.outfit } : null;
}

/**
 * The outfits a runway show cycles through: the chosen collection's, in its
 * order, or every saved outfit when none is chosen or it has been deleted.
 */
export function runwayLooks(saved: readonly SavedOutfit[], collections: readonly Collection[], collectionId: string | null): SavedOutfit[] {
  const collection = collectionId ? collections.find((c) => c.id === collectionId) : undefined;
  if (!collection) return [...saved];
  return collection.outfitIds.flatMap((id) => saved.find((o) => o.id === id) ?? []);
}

const ACCENT_SLOTS = ['dress', 'top', 'outerwear', 'bottom', 'base'] as const;

/** Her outfit's main colour, for places that draw her flat (the 2D fallback). */
export function outfitAccent(outfit: Outfit, lookup: ItemLookup = getItem): string {
  for (const slot of ACCENT_SLOTS) {
    const worn = outfit[slot];
    const colour = worn && lookup(worn.item)?.variants.find((v) => v.id === worn.variant)?.colors[0];
    if (colour) return colour;
  }
  return '#6d1a30';
}
