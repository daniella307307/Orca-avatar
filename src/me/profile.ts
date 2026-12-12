import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage, shareStore } from '../platform/storage';

export const VIBES = [
  { id: 'dreamy', label: 'Dreamy', emoji: '🌙' },
  { id: 'sparkly', label: 'Sparkly', emoji: '✨' },
  { id: 'cozy', label: 'Cozy', emoji: '🧸' },
  { id: 'bold', label: 'Bold', emoji: '🔥' },
  { id: 'sleepy', label: 'Sleepy', emoji: '😴' },
  { id: 'chaotic', label: 'Chaotic', emoji: '🌀' },
] as const;

export type VibeId = (typeof VIBES)[number]['id'];

export const FAVORITE_SLOTS = [
  { id: 'colour', label: 'Favourite colour', emoji: '🎨' },
  { id: 'song', label: 'Favourite song', emoji: '🎵' },
  { id: 'snack', label: 'Favourite snack', emoji: '🍡' },
  { id: 'place', label: 'Favourite place', emoji: '🏝️' },
] as const;

export type FavoriteSlot = (typeof FAVORITE_SLOTS)[number]['id'];

export interface Profile {
  name: string;
  twinName: string;
  about: string;
  vibe: VibeId;
  favorites: Record<FavoriteSlot, string>;
}

export const DEFAULT_TWIN_NAME = 'Muse';
export const LIMITS = { name: 40, twinName: 24, about: 280, favorite: 60 } as const;

export const DEFAULT_PROFILE: Profile = {
  name: '',
  twinName: DEFAULT_TWIN_NAME,
  about: '',
  vibe: 'dreamy',
  favorites: { colour: '', song: '', snack: '', place: '' },
};

const text = (value: unknown, max: number, fallback: string) => (typeof value === 'string' ? value.slice(0, max) : fallback);

const isVibe = (value: unknown): value is VibeId => VIBES.some((v) => v.id === value);

/** Parses anything (old saves, hand-edited storage) into a valid Profile. Never throws. */
export function parseProfile(raw: unknown): Profile {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Profile, unknown>>;
  const fav = (p.favorites && typeof p.favorites === 'object' ? p.favorites : {}) as Record<string, unknown>;
  return {
    name: text(p.name, LIMITS.name, DEFAULT_PROFILE.name),
    twinName: text(p.twinName, LIMITS.twinName, DEFAULT_TWIN_NAME),
    about: text(p.about, LIMITS.about, DEFAULT_PROFILE.about),
    vibe: isVibe(p.vibe) ? p.vibe : DEFAULT_PROFILE.vibe,
    favorites: Object.fromEntries(FAVORITE_SLOTS.map((s) => [s.id, text(fav[s.id], LIMITS.favorite, '')])) as Record<FavoriteSlot, string>,
  };
}

/** The name to show for the user, or '' while they have not told us. */
export const displayName = (p: Pick<Profile, 'name'>) => p.name.trim();
/** The twin's name, falling back to the default while the field is empty. */
export const displayTwinName = (p: Pick<Profile, 'twinName'>) => p.twinName.trim() || DEFAULT_TWIN_NAME;

interface ProfileActions {
  update(patch: Partial<Omit<Profile, 'favorites'>>): void;
  setFavorite(slot: FavoriteSlot, value: string): void;
}

/** What you chose to tell ORCA about yourself. Stays in this browser. */
export const useProfile = shareStore(create<Profile & ProfileActions>()(
  persist(
    (set) => ({
      ...DEFAULT_PROFILE,
      update: (patch) => set((s) => parseProfile({ ...s, ...patch })),
      setFavorite: (slot, value) => set((s) => parseProfile({ ...s, favorites: { ...s.favorites, [slot]: value } })),
    }),
    {
      name: 'orca.me.v1',
      storage: jsonStorage,
      partialize: ({ name, twinName, about, vibe, favorites }) => ({ name, twinName, about, vibe, favorites }),
      merge: (persisted, current) => ({ ...current, ...parseProfile(persisted) }),
    },
  ),
));

export const useName = () => useProfile((s) => displayName(s));
export const useTwinName = () => useProfile((s) => displayTwinName(s));
