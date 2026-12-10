import type { AchievementId } from './achievements';

export interface CatalogItem<Id extends string> {
  readonly id: Id;
  readonly name: string;
  /** Locked until this milestone is reached. Omit for starter items. */
  readonly unlock?: AchievementId;
}

export interface Swatch {
  readonly id: string;
  readonly name: string;
  readonly hex: string;
}

const items = <Id extends string>(list: readonly CatalogItem<Id>[]) => list;

export const POSES = items([
  { id: 'confident', name: 'Confident' },
  { id: 'cute', name: 'Cute' },
  { id: 'power', name: 'Power' },
  { id: 'playful', name: 'Playful', unlock: 'first-hello' },
] as const);

/**
 * Ids are persisted, so they never change. Display names follow the pastel
 * re-skin: `midnight-loft` is now the moonlit lavender loft, and so on.
 */
export const ENVIRONMENTS = items([
  { id: 'pastel-atelier', name: 'Pastel atelier' },
  { id: 'midnight-loft', name: 'Moonlit lavender loft' },
  { id: 'plum-studio', name: 'Lilac studio' },
  { id: 'celestial-terrace', name: 'Pastel twilight terrace', unlock: 'world-traveler' },
] as const);

export type PoseId = (typeof POSES)[number]['id'];
export type EnvironmentId = (typeof ENVIRONMENTS)[number]['id'];

/** Colourways of the stand-in dress and shoes (`builtin/stand-in-*` variants). */
export const OUTFIT_COLORS: readonly Swatch[] = [
  { id: 'burgundy', name: 'Burgundy', hex: '#6d1a30' },
  { id: 'plum', name: 'Plum', hex: '#5b2152' },
  { id: 'black', name: 'Noir', hex: '#17111a' },
  { id: 'purple', name: 'Amethyst', hex: '#6f3aa0' },
  { id: 'wine', name: 'Wine', hex: '#4a0f22' },
  { id: 'blush-pink', name: 'Blush pink', hex: '#f4a6c0' },
  { id: 'lavender', name: 'Lavender', hex: '#c3a8f0' },
  { id: 'baby-blue', name: 'Baby blue', hex: '#a8d2f5' },
  { id: 'peach', name: 'Peach', hex: '#ffc4a3' },
  { id: 'cream', name: 'Cream', hex: '#fff1d6' },
];

export const HAIR_COLORS: readonly Swatch[] = [
  { id: 'espresso', name: 'Espresso', hex: '#24150f' },
  { id: 'raven', name: 'Raven', hex: '#0d0a0d' },
  { id: 'black-plum', name: 'Black plum', hex: '#2d1029' },
  { id: 'black-cherry', name: 'Black cherry', hex: '#3b0f1b' },
  { id: 'pastel-pink', name: 'Pastel pink', hex: '#f5a9c8' },
  { id: 'lilac', name: 'Lilac', hex: '#bfa2e8' },
  { id: 'honey-blonde', name: 'Honey blonde', hex: '#e2b66a' },
  { id: 'platinum', name: 'Platinum', hex: '#eee6e8' },
  { id: 'hair-baby-blue', name: 'Baby blue', hex: '#9fd0f2' },
];

export const SKIN_TONES: readonly Swatch[] = [
  { id: 'porcelain', name: 'Porcelain', hex: '#f2d4c2' },
  { id: 'honey', name: 'Honey', hex: '#dba582' },
  { id: 'caramel', name: 'Caramel', hex: '#b57a55' },
  { id: 'cocoa', name: 'Cocoa', hex: '#8a5638' },
  { id: 'ebony', name: 'Ebony', hex: '#5a3624' },
];

/** Her body and stage. What she wears lives in the closet (`src/wardrobe`). */
export interface AvatarLook {
  hairColor: string;
  skinTone: string;
  pose: PoseId;
  environment: EnvironmentId;
}

export const DEFAULT_LOOK: AvatarLook = {
  hairColor: '#24150f',
  skinTone: '#5a3624',
  pose: 'confident',
  environment: 'pastel-atelier',
};

const pick = <Id extends string>(list: readonly CatalogItem<Id>[], value: unknown, fallback: Id): Id =>
  list.some((i) => i.id === value) ? (value as Id) : fallback;
const pickSwatch = (list: readonly Swatch[], value: unknown, fallback: string) =>
  list.some((s) => s.hex === value) ? (value as string) : fallback;

/** Parses stored or imported data into a valid look. Unknown values fall back to defaults. */
export function parseLook(raw: unknown): AvatarLook {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_LOOK;
  return {
    hairColor: pickSwatch(HAIR_COLORS, r.hairColor, d.hairColor),
    skinTone: pickSwatch(SKIN_TONES, r.skinTone, d.skinTone),
    pose: pick(POSES, r.pose, d.pose),
    environment: pick(ENVIRONMENTS, r.environment, d.environment),
  };
}
