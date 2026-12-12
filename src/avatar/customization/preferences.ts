import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage, shareStore } from '../../platform/storage';
import { DEFAULT_LOOK, parseLook, type AvatarLook, type EnvironmentId } from './catalog';

export type DockSide = 'left' | 'right';
export type FloatingMode = 'compact' | 'expanded' | 'hidden';

/**
 * What she wore before the closet existed, carried from the v1 look until the
 * closet turns it into her first outfit and clears it.
 */
export interface LegacyOutfit {
  readonly outfitColor?: string;
  readonly jewelry?: readonly string[];
  readonly accessory?: string;
}

export interface MusePreferences {
  look: AvatarLook;
  dock: DockSide;
  floating: FloatingMode;
  lookChanges: number;
  environmentsVisited: EnvironmentId[];
  legacyOutfit: LegacyOutfit | null;
}

interface MuseActions {
  updateLook(patch: Partial<AvatarLook>): void;
  setDock(dock: DockSide): void;
  setFloating(mode: FloatingMode): void;
}

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

/** Reads the clothing fields of a pre-closet look; null when there are none. */
export function parseLegacyOutfit(raw: unknown): LegacyOutfit | null {
  const r = asRecord(raw);
  const outfitColor = typeof r.outfitColor === 'string' ? r.outfitColor : undefined;
  const jewelry = Array.isArray(r.jewelry) ? r.jewelry.filter((j): j is string => typeof j === 'string') : undefined;
  const accessory = typeof r.accessory === 'string' ? r.accessory : undefined;
  return outfitColor === undefined && jewelry === undefined && accessory === undefined ? null : { outfitColor, jewelry, accessory };
}

/**
 * v0 → v1: the pastel atelier replaced the dark rooms, so existing users land in it once.
 * v1 → v2: clothing moved to the closet; the old look's clothing waits in `legacyOutfit`
 * until the closet (a separately loaded chunk) adopts it.
 */
export function migratePreferences(persisted: unknown, version: number): unknown {
  if (typeof persisted !== 'object' || persisted === null) return persisted;
  let p = persisted as Record<string, unknown>;
  if (version < 1) {
    const visited = Array.isArray(p.environmentsVisited) ? p.environmentsVisited : [];
    p = {
      ...p,
      look: { ...asRecord(p.look), environment: DEFAULT_LOOK.environment },
      environmentsVisited: [...new Set([...visited, DEFAULT_LOOK.environment])],
    };
  }
  if (version < 2) p = { ...p, legacyOutfit: parseLegacyOutfit(p.look) };
  return p;
}

const DEFAULTS: MusePreferences = {
  look: DEFAULT_LOOK,
  dock: 'right',
  floating: 'compact',
  lookChanges: 0,
  environmentsVisited: [DEFAULT_LOOK.environment],
  legacyOutfit: null,
};

/**
 * Muse preferences. Persisted through `jsonStorage`, which a host app can
 * point at its own user-preferences API.
 */
export const useMusePreferences = shareStore(create<MusePreferences & MuseActions>()(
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
      version: 2,
      migrate: migratePreferences,
      storage: jsonStorage,
      partialize: ({ look, dock, floating, lookChanges, environmentsVisited, legacyOutfit }) => ({
        look,
        dock,
        floating,
        lookChanges,
        environmentsVisited,
        legacyOutfit,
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
          legacyOutfit: parseLegacyOutfit(p.legacyOutfit),
        };
      },
    },
  ),
));
