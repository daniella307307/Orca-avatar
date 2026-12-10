import { parseRecipe } from './generate/recipe';
import {
  AESTHETICS,
  BODY_REGIONS,
  CATEGORIES,
  ITEM_ID_PATTERN,
  SLOTS,
  type ItemAsset,
  type ItemId,
  type Variant,
  type WardrobeItem,
} from './types';

const FACE_AREAS = ['lips', 'cheeks', 'eyelids', 'eyeliner'] as const;
const HEX = /^#[0-9a-f]{6}$/i;

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const subset = <T extends string>(list: readonly T[], v: unknown): T[] | null =>
  Array.isArray(v) && v.every((x) => oneOf(list, x)) ? (v as T[]) : null;

function parseVariants(v: unknown): Variant[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: Variant[] = [];
  for (const x of v) {
    if (typeof x !== 'object' || x === null) return null;
    const r = x as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
    if (!Array.isArray(r.colors) || r.colors.length === 0 || !r.colors.every((c) => typeof c === 'string' && HEX.test(c))) return null;
    out.push({ id: r.id, name: r.name.slice(0, 40), colors: r.colors as string[] });
  }
  return out;
}

/** Only the asset kinds that can be described in data (recipes, makeup layers, GLBs); built-ins and attachments are declared in code. */
function parseAsset(v: unknown): ItemAsset | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (r.kind === 'generated') {
    const recipe = parseRecipe(r.recipe);
    return recipe && { kind: 'generated', recipe };
  }
  if (r.kind === 'face-layer' && typeof r.layer === 'object' && r.layer !== null) {
    const l = r.layer as Record<string, unknown>;
    const opacity = l.opacity;
    if (oneOf(FACE_AREAS, l.area) && typeof opacity === 'number' && opacity >= 0 && opacity <= 1) return { kind: 'face-layer', layer: { area: l.area, opacity } };
    return null;
  }
  if (r.kind === 'glb' && typeof r.url === 'string') return { kind: 'glb', url: r.url };
  return null;
}

/** Parses one wardrobe item from untrusted JSON. Returns null for anything malformed. */
export function parseItem(raw: unknown): WardrobeItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !ITEM_ID_PATTERN.test(r.id)) return null;
  if (typeof r.name !== 'string' || r.name.length === 0) return null;
  if (!oneOf(SLOTS, r.slot)) return null;
  const covers = r.covers === undefined ? [] : subset(SLOTS, r.covers);
  const categories = subset(CATEGORIES, r.categories);
  const aesthetics = r.aesthetics === undefined ? [] : subset(AESTHETICS, r.aesthetics);
  const hides = r.hides === undefined ? [] : subset(BODY_REGIONS, r.hides);
  const variants = parseVariants(r.variants);
  const asset = parseAsset(r.asset);
  if (!covers || !categories || categories.length === 0 || !aesthetics || !hides || !variants || !asset) return null;
  return {
    id: r.id as ItemId,
    name: r.name.slice(0, 60),
    slot: r.slot,
    covers,
    categories,
    aesthetics,
    hides,
    asset,
    variants,
    source: 'private',
  };
}
