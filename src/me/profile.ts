import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage, shareStore } from '../platform/storage';
import { DEFAULT_PROFILE, displayName, displayTwinName, parseProfile, PROFILE_KEY, type FavoriteSlot, type Profile } from './model';

export {
  DEFAULT_PROFILE,
  DEFAULT_TWIN_NAME,
  displayName,
  displayTwinName,
  FAVORITE_SLOTS,
  LIMITS,
  parseProfile,
  VIBES,
  type FavoriteSlot,
  type Profile,
  type VibeId,
} from './model';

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
      name: PROFILE_KEY,
      storage: jsonStorage,
      partialize: ({ name, twinName, about, vibe, favorites }) => ({ name, twinName, about, vibe, favorites }),
      merge: (persisted, current) => ({ ...current, ...parseProfile(persisted) }),
    },
  ),
));

export const useName = () => useProfile((s) => displayName(s));
export const useTwinName = () => useProfile((s) => displayTwinName(s));
