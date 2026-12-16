import type { AchievementId } from '../avatar/customization/achievements';
import type { GarmentRecipe } from './generate/recipe';

/**
 * The wardrobe contract. Everything that lists, wears or renders clothing
 * speaks in these types: the closet store and try-on UI on one side, the
 * garment generator and the VRM renderer on the other.
 */

/** Where an item is worn. An item fills its own slot plus every slot in `covers`. */
export const SLOTS = [
  'base',
  'top',
  'bottom',
  'dress',
  'outerwear',
  'legwear',
  'socks',
  'shoes',
  'bag',
  'necklace',
  'earrings',
  'bracelet',
  'watch',
  'eyewear',
  'hat',
  'hair',
  'hair-accessory',
  'makeup-lips',
  'makeup-cheeks',
  'makeup-eyes',
] as const;
export type SlotId = (typeof SLOTS)[number];

/** Slots that can never be emptied. `base` is the modest innerwear layer under everything. */
export const REQUIRED_SLOTS: readonly SlotId[] = ['base', 'hair'];

export const CATEGORIES = [
  'dresses',
  'mini-dresses',
  'evening-gowns',
  'casual',
  'streetwear',
  'office',
  'crop-tops',
  'shirts-blouses',
  'jeans-trousers',
  'skirts',
  'shorts',
  'jackets-coats',
  'hoodies',
  'matching-sets',
  'sportswear',
  'sleepwear',
  'swimwear',
  'traditional',
  'shoes',
  'sneakers',
  'boots',
  'heels',
  'bags',
  'jewelry',
  'watches',
  'sunglasses',
  'hats',
  'hairstyles',
  'makeup',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const AESTHETICS = [
  'old-money',
  'coquette',
  'streetwear',
  'y2k',
  'minimalist',
  'elegant',
  'soft-girl',
  'baddie',
  'casual-chic',
  'corporate-chic',
  'athleisure',
  'romantic',
] as const;
export type Aesthetic = (typeof AESTHETICS)[number];

/** Body areas the renderer hides under an item so skin never pokes through it. */
export const BODY_REGIONS = [
  'neck',
  'shoulders',
  'chest',
  'belly',
  'hips',
  'upper-arms',
  'forearms',
  'hands',
  'thighs',
  'knees',
  'calves',
  'feet',
] as const;
export type BodyRegion = (typeof BODY_REGIONS)[number];

/** `<pack>/<name>`, lowercase kebab-case on both sides, e.g. `builtin/stand-in-dress`. */
export type ItemId = `${string}/${string}`;
export const ITEM_ID_PATTERN = /^[a-z0-9-]+\/[a-z0-9-]+$/;

/** Rigid meshes built in code and mounted on a bone. */
export type AttachmentModel = 'scorpio-pendant' | 'gold-hoops' | 'star-cuffs' | 'handbag' | 'sunglasses' | 'star-halo';

/** Makeup painted onto the face texture. */
export interface FaceLayer {
  readonly area: 'lips' | 'cheeks' | 'eyelids' | 'eyeliner';
  readonly opacity: number;
}

export type ItemAsset =
  /** A part of the loaded VRM itself (the stand-in's dress, shoes or hair). */
  | { readonly kind: 'builtin'; readonly part: 'onepiece' | 'shoes' | 'hair' }
  /** Built at runtime from the base body and a parametric recipe. */
  | { readonly kind: 'generated'; readonly recipe: GarmentRecipe }
  /** A code-built rigid mesh on a bone. */
  | { readonly kind: 'attachment'; readonly model: AttachmentModel }
  | { readonly kind: 'face-layer'; readonly layer: FaceLayer }
  /** An imported, pre-rigged GLB skinned to the VRoid skeleton (asset pipeline). */
  | { readonly kind: 'glb'; readonly url: string };

/** One colourway of an item. What each colour means is up to the asset (body, trim, pattern…). */
export interface Variant {
  readonly id: string;
  readonly name: string;
  /** Hex colours, at least one. */
  readonly colors: readonly string[];
}

export interface WardrobeItem {
  readonly id: ItemId;
  readonly name: string;
  readonly slot: SlotId;
  /** Extra slots this item occupies: a dress covers top and bottom. */
  readonly covers: readonly SlotId[];
  readonly categories: readonly Category[];
  readonly aesthetics: readonly Aesthetic[];
  /** Body regions hidden while this item is worn. */
  readonly hides: readonly BodyRegion[];
  readonly asset: ItemAsset;
  /** At least one. The first is the default. */
  readonly variants: readonly Variant[];
  /** `builtin` ships in the repo; `private` comes from the gitignored wardrobe-private/ folder. */
  readonly source: 'builtin' | 'private';
  readonly unlock?: AchievementId;
}

export interface WornItem {
  readonly item: ItemId;
  readonly variant: string;
}

/** What she is wearing, slot by slot. A covering item appears only under its own slot. */
export type Outfit = Readonly<Partial<Record<SlotId, WornItem>>>;

/**
 * What she wore before the closet existed, carried from the v1 look until the
 * closet turns it into her first outfit and clears it.
 */
export interface LegacyOutfit {
  readonly outfitColor?: string;
  readonly jewelry?: readonly string[];
  readonly accessory?: string;
}
