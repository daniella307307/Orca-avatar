import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage } from '../../platform/storage';
import { DEFAULT_LOOK, parseLook, type AvatarLook, type EnvironmentId } from './catalog';

export type DockSide = 'left' | 'right';
export type FloatingMode = 'compact' | 'expanded' | 'hidden';

export interface MusePreferences {
  look: AvatarLook;
  dock: DockSide;
  floating: FloatingMode;
  lookChanges: number;
  environmentsVisited: EnvironmentId[];
}

interface MuseActions {
  updateLook(patch: Partial<AvatarLook>): void;
  setDock(dock: DockSide): void;
  setFloating(mode: FloatingMode): void;
}

/** v0 → v1: the pastel atelier replaced the dark rooms, so existing users land in it once. */
export function migratePreferences(persisted: unknown, version: number): unknown {
  if (version >= 1 || typeof persisted !== 'object' || persisted === null) return persisted;
  const p = persisted as Partial<MusePreferences>;
  const look = typeof p.look === 'object' && p.look !== null ? p.look : {};
  const visited = Array.isArray(p.environmentsVisited) ? p.environmentsVisited : [];
  return {
    ...p,
    look: { ...look, environment: DEFAULT_LOOK.environment },
    environmentsVisited: [...new Set([...visited, DEFAULT_LOOK.environment])],
  };
}

const DEFAULTS: MusePreferences = {
  look: DEFAULT_LOOK,
  dock: 'right',
  floating: 'compact',
  lookChanges: 0,
  environmentsVisited: [DEFAULT_LOOK.environment],
};

/**
 * Muse preferences. Persisted through `jsonStorage`, which a host app can
 * point at its own user-preferences API.
 */
export const useMusePreferences = create<MusePreferences & MuseActions>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      updateLook: (patch) =>
        set((s) => {
          const look = parseLook({ ...s.look, ...patch });
          return {
            look,
            lookChanges: s.lookChanges + 1,
            environmentsVisited: s.environmentsVisited.includes(look.environment)
              ? s.environmentsVisited
              : [...s.environmentsVisited, look.environment],
          };
        }),
      setDock: (dock) => set({ dock }),
      setFloating: (floating) => set({ floating }),
    }),
    {
      name: 'orca.muse.v1',
      version: 1,
      migrate: migratePreferences,
      storage: jsonStorage,
      partialize: ({ look, dock, floating, lookChanges, environmentsVisited }) => ({
        look,
        dock,
        floating,
        lookChanges,
        environmentsVisited,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<MusePreferences>;
        return {
          ...current,
          look: parseLook(p.look),
          dock: p.dock === 'left' ? 'left' : 'right',
          floating: p.floating === 'expanded' || p.floating === 'hidden' ? p.floating : 'compact',
          lookChanges: typeof p.lookChanges === 'number' ? p.lookChanges : 0,
          environmentsVisited: Array.isArray(p.environmentsVisited)
            ? [...new Set(p.environmentsVisited.map((e) => parseLook({ environment: e }).environment))]
            : current.environmentsVisited,
        };
      },
    },
  ),
);
