import { OUTFIT_COLORS } from '../avatar/customization/catalog';
import { parseItem } from './parse';
import type { ItemId, Outfit, Variant, WardrobeItem } from './types';

const swatchVariants = (): Variant[] => OUTFIT_COLORS.map((s) => ({ id: s.id, name: s.name, colors: [s.hex] }));
const single = (hex: string): Variant[] => [{ id: 'default', name: 'Default', colors: [hex] }];

const SHELL = {
  shape: 'shell',
  looseness: 0,
  neckline: { depth: 0.03, backDepth: 0.02, width: 0.07 },
  shoulders: 'full',
  sleeve: 'short',
  sleeveFlare: 0,
  legLength: 'none',
  legCut: 0,
  legFlare: 0,
  hem: 3.4,
  top: 7,
  fabric: { pattern: 'solid' },
} as const;

/** Items that ship in the repo: the stand-in's own clothes, the base layer and the code-built accessories. */
export const BUILTIN_ITEMS: readonly WardrobeItem[] = [
  {
    id: 'builtin/base-innerwear',
    name: 'Base layer',
    slot: 'base',
    covers: [],
    categories: ['sleepwear'],
    aesthetics: ['minimalist'],
    hides: [],
    asset: {
      kind: 'generated',
      // Modest sports-style underwear: a strapless bandeau over the bust and short boy-shorts. Cropped outfits leave the midriff bare.
      recipe: {
        shape: 'composite',
        parts: [
          { ...SHELL, regions: ['shoulders', 'chest'], offset: 0.003, shoulders: 'strapless', neckline: { depth: 0.05, backDepth: 0.05, width: 0.07 }, sleeve: 'none', hem: 4.95 },
          { ...SHELL, regions: ['belly', 'hips', 'thighs'], offset: 0.003, sleeve: 'none', legLength: 'shorts', legCut: 0.02, top: 4.1 },
        ],
      },
    },
    variants: single('#f4e6ee'),
    source: 'builtin',
  },
  {
    id: 'builtin/stand-in-dress',
    name: 'Ruffle dress',
    slot: 'dress',
    covers: ['top', 'bottom'],
    categories: ['dresses', 'mini-dresses'],
    aesthetics: ['coquette', 'romantic'],
    hides: [],
    asset: { kind: 'builtin', part: 'onepiece' },
    variants: swatchVariants(),
    source: 'builtin',
  },
  {
    id: 'builtin/stand-in-shoes',
    name: 'Platform heels',
    slot: 'shoes',
    covers: [],
    categories: ['shoes', 'heels'],
    aesthetics: ['coquette', 'baddie'],
    hides: [],
    asset: { kind: 'builtin', part: 'shoes' },
    variants: swatchVariants(),
    source: 'builtin',
  },
  {
    id: 'builtin/stand-in-hair',
    name: 'Side ponytail',
    slot: 'hair',
    covers: [],
    categories: ['hairstyles'],
    aesthetics: ['soft-girl'],
    hides: [],
    asset: { kind: 'builtin', part: 'hair' },
    variants: single('#24150f'),
    source: 'builtin',
  },
  {
    id: 'builtin/scorpio-pendant',
    name: 'Scorpio pendant',
    slot: 'necklace',
    covers: [],
    categories: ['jewelry'],
    aesthetics: ['elegant'],
    hides: [],
    asset: { kind: 'attachment', model: 'scorpio-pendant' },
    variants: single('#e7bd68'),
    source: 'builtin',
  },
  {
    id: 'builtin/gold-hoops',
    name: 'Gold hoops',
    slot: 'earrings',
    covers: [],
    categories: ['jewelry'],
    aesthetics: ['baddie', 'old-money'],
    hides: [],
    asset: { kind: 'attachment', model: 'gold-hoops' },
    variants: single('#e7bd68'),
    source: 'builtin',
    unlock: 'stylist',
  },
  {
    id: 'builtin/star-cuffs',
    name: 'Star cuffs',
    slot: 'bracelet',
    covers: [],
    categories: ['jewelry'],
    aesthetics: ['y2k'],
    hides: [],
    asset: { kind: 'attachment', model: 'star-cuffs' },
    variants: single('#e7bd68'),
    source: 'builtin',
    unlock: 'stargazer',
  },
  {
    id: 'builtin/mini-handbag',
    name: 'Mini handbag',
    slot: 'bag',
    covers: [],
    categories: ['bags'],
    aesthetics: ['old-money', 'elegant'],
    hides: [],
    asset: { kind: 'attachment', model: 'handbag' },
    variants: single('#6d1a30'),
    source: 'builtin',
  },
  {
    id: 'builtin/cat-eye-sunglasses',
    name: 'Cat-eye sunglasses',
    slot: 'eyewear',
    covers: [],
    categories: ['sunglasses'],
    aesthetics: ['baddie', 'y2k'],
    hides: [],
    asset: { kind: 'attachment', model: 'sunglasses' },
    variants: single('#17111a'),
    source: 'builtin',
    unlock: 'explorer',
  },
  {
    id: 'builtin/star-halo',
    name: 'Star halo',
    slot: 'hair-accessory',
    covers: [],
    categories: ['hats'],
    aesthetics: ['soft-girl'],
    hides: [],
    asset: { kind: 'attachment', model: 'star-halo' },
    variants: single('#ffe7a3'),
    source: 'builtin',
    unlock: 'collector',
  },
];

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

/** What she wears on first launch, and what a fresh clone always has. */
export const DEFAULT_OUTFIT: Outfit = {
  base: { item: 'builtin/base-innerwear', variant: 'default' },
  dress: { item: 'builtin/stand-in-dress', variant: 'burgundy' },
  shoes: { item: 'builtin/stand-in-shoes', variant: 'burgundy' },
  hair: { item: 'builtin/stand-in-hair', variant: 'default' },
  necklace: { item: 'builtin/scorpio-pendant', variant: 'default' },
};
