import { CATEGORIES, REQUIRED_SLOTS, SLOTS, type Aesthetic, type Category, type ItemId, type SlotId, type WardrobeItem } from './types';

const title = (id: string) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Display names. Derived from the id, so a new slot, category or aesthetic needs no edit here to show up. */
export const slotLabel = (slot: SlotId) => (slot === 'base' ? 'Base layer' : slot === 'makeup-lips' ? 'Lips' : slot === 'makeup-cheeks' ? 'Cheeks' : slot === 'makeup-eyes' ? 'Eyes' : title(slot));
export const categoryLabel = (c: Category) => title(c);
export const AESTHETIC_LABELS: Record<Aesthetic, string> = {
  'old-money': 'Old money',
  coquette: 'Coquette',
  streetwear: 'Streetwear',
  y2k: 'Y2K',
  minimalist: 'Minimalist',
  elegant: 'Elegant',
  'soft-girl': 'Soft girl',
  baddie: 'Baddie',
  'casual-chic': 'Casual chic',
  'corporate-chic': 'Corporate chic',
  athleisure: 'Athleisure',
  romantic: 'Romantic',
};

/** A stand-in picture for a piece: no fake product photos, just a glyph on a colour wash. */
const CATEGORY_GLYPHS: Record<Category, string> = {
  dresses: '👗', 'mini-dresses': '👗', 'evening-gowns': '👗', casual: '👕', streetwear: '🧢', office: '💼',
  'crop-tops': '👚', 'shirts-blouses': '👚', 'jeans-trousers': '👖', skirts: '💃', shorts: '🩳', 'jackets-coats': '🧥',
  hoodies: '🧥', 'matching-sets': '🎀', sportswear: '🏋️', sleepwear: '🌙', swimwear: '👙', traditional: '🪷',
  shoes: '👠', sneakers: '👟', boots: '🥾', heels: '👠', bags: '👜', jewelry: '💍', watches: '⌚', sunglasses: '🕶️',
  hats: '👒', hairstyles: '💇‍♀️', makeup: '💄',
};
const SLOT_GLYPHS: Record<SlotId, string> = {
  base: '🩱', top: '👚', bottom: '👖', dress: '👗', outerwear: '🧥', legwear: '🧦', socks: '🧦', shoes: '👠', bag: '👜',
  necklace: '📿', earrings: '💎', bracelet: '✨', watch: '⌚', eyewear: '🕶️', hat: '👒', hair: '💇‍♀️',
  'hair-accessory': '🎀', 'makeup-lips': '💄', 'makeup-cheeks': '🌸', 'makeup-eyes': '👁️',
};
export const categoryGlyph = (c: Category) => CATEGORY_GLYPHS[c];
export const itemGlyph = (item: Pick<WardrobeItem, 'categories' | 'slot'>) => {
  const first = item.categories[0];
  return first ? CATEGORY_GLYPHS[first] : SLOT_GLYPHS[item.slot];
};

/** Everything you can browse: all but the always-worn base layer. */
export const browsable = (items: readonly WardrobeItem[]) => items.filter((i) => i.slot !== 'base');

/** Categories that have at least one item, in the catalogue's own order. */
export function availableCategories(items: readonly WardrobeItem[]): Category[] {
  const present = new Set(items.flatMap((i) => i.categories));
  return CATEGORIES.filter((c) => present.has(c));
}

export type CategoryFilter = Category | 'all' | 'favourites';

export interface BrowseFilter {
  readonly category: CategoryFilter;
  /** Matches any of these. Empty means no aesthetic filter. */
  readonly aesthetics: readonly Aesthetic[];
  readonly query: string;
}

export const NO_FILTER: BrowseFilter = { category: 'all', aesthetics: [], query: '' };

/** Filters and orders items: by slot, then name. */
export function filterItems(items: readonly WardrobeItem[], filter: BrowseFilter, favourites: readonly ItemId[]): WardrobeItem[] {
  const query = filter.query.trim().toLowerCase();
  return items
    .filter((i) => {
      if (filter.category === 'favourites' ? !favourites.includes(i.id) : filter.category !== 'all' && !i.categories.includes(filter.category)) return false;
      if (filter.aesthetics.length > 0 && !i.aesthetics.some((a) => filter.aesthetics.includes(a))) return false;
      return !query || i.name.toLowerCase().includes(query) || slotLabel(i.slot).toLowerCase().includes(query);
    })
    .sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.name.localeCompare(b.name));
}

export const canRemove = (slot: SlotId) => !REQUIRED_SLOTS.includes(slot);
