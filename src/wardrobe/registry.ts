import { parseItem } from './parse';
import { BUILTIN_ITEMS } from './builtins';
import type { ItemId, WardrobeItem } from './types';

/**
 * AI-generated items live in the gitignored `wardrobe-private/items/` folder, one
 * JSON file per item. A fresh clone has none, and that is fine.
 */
const privateFiles = import.meta.glob<unknown>('/wardrobe-private/items/*.json', { eager: true, import: 'default' });

function loadPrivateItems(): WardrobeItem[] {
  const out: WardrobeItem[] = [];
  for (const [path, raw] of Object.entries(privateFiles)) {
    const item = parseItem(raw);
    if (item) out.push(item);
    else if (import.meta.env.DEV) console.warn(`[wardrobe] skipped malformed item ${path}`);
  }
  return out;
}

function byId(items: readonly WardrobeItem[]): ReadonlyMap<ItemId, WardrobeItem> {
  const map = new Map<ItemId, WardrobeItem>();
  for (const item of items) if (!map.has(item.id)) map.set(item.id, item);
  return map;
}

const ITEMS = byId([...BUILTIN_ITEMS, ...loadPrivateItems()]);

export const getItems = (): readonly WardrobeItem[] => [...ITEMS.values()];
export const getItem = (id: ItemId): WardrobeItem | undefined => ITEMS.get(id);
