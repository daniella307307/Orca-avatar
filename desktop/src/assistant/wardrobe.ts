import { ACHIEVEMENTS, reachedAchievements, type MilestoneStats } from '../../../src/avatar/customization/achievements';
import { DEFAULT_LOOK, parseLook } from '../../../src/avatar/customization/catalog';
import { browsable } from '../../../src/wardrobe/browse';
import { parseCloset, step, type ClosetData } from '../../../src/wardrobe/closetData';
import { sanitize, wear } from '../../../src/wardrobe/resolver';
import { SLOTS, type Outfit, type WardrobeItem } from '../../../src/wardrobe/types';
import { matchName } from './names';
import { storedState, withState } from './persisted';

export const CLOSET_KEY = 'orca.closet.v1';
const MUSE_KEY = 'orca.muse.v1';
const ACTIVITY_KEY = 'orca.activity.v1';
/** The closet store's persist version. */
const CLOSET_VERSION = 1;
const MUSE_VERSION = 2;

/** The pieces she wears, by name. The base layer is left out: it is always worn and never the point. */
export type Wearing = readonly string[];

export type TryItemResult =
  | { readonly ok: true; readonly item: string; readonly changed: boolean; readonly wearing: Wearing }
  | { readonly ok: false; readonly error: 'not-found'; readonly items: readonly string[] }
  | { readonly ok: false; readonly error: 'ambiguous'; readonly candidates: readonly string[] }
  | { readonly ok: false; readonly error: 'locked'; readonly item: string; readonly milestone: string };

export type WearSavedResult =
  | { readonly ok: true; readonly outfit: string; readonly changed: boolean; readonly wearing: Wearing }
  | { readonly ok: false; readonly error: 'not-found'; readonly outfits: readonly string[] }
  | { readonly ok: false; readonly error: 'ambiguous'; readonly candidates: readonly string[] };

export interface WardrobeEditor {
  tryItem(query: string): TryItemResult;
  wearSaved(query: string): WearSavedResult;
}

export interface WardrobeEditorDeps {
  /** The catalogue the pages show: the public items, and the private ones when the build has them. */
  readonly items: readonly WardrobeItem[];
  readonly read: (key: string) => string | null;
  /** Main's write of a whole value, sent to every window. */
  readonly write: (key: string, value: string) => void;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The stats the milestones panel reads, from the stored history and Muse preferences, the way their stores read them. */
function milestoneStats(read: WardrobeEditorDeps['read']): MilestoneStats {
  const history = storedState(read(ACTIVITY_KEY));
  const muse = storedState(read(MUSE_KEY));
  return {
    modulesVisited: strings(history['modulesVisited']),
    daysActive: strings(history['daysActive']),
    interactions: strings(history['interactions']),
    lookChanges: typeof muse['lookChanges'] === 'number' ? muse['lookChanges'] : 0,
    environmentsVisited: Array.isArray(muse['environmentsVisited'])
      ? [...new Set(muse['environmentsVisited'].map((e) => parseLook({ environment: e }).environment))]
      : [DEFAULT_LOOK.environment],
  };
}

/** Her edits to what she wears, made in main so every window's closet follows. */
export function createWardrobeEditor({ items, read, write }: WardrobeEditorDeps): WardrobeEditor {
  const byId = new Map<string, WardrobeItem>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  const lookup = (id: string) => byId.get(id);
  const pickable = browsable([...byId.values()]);

  const wearingNames = (outfit: Outfit): Wearing =>
    SLOTS.flatMap((slot) => {
      const worn = outfit[slot];
      const item = worn && slot !== 'base' ? lookup(worn.item) : undefined;
      return item ? [item.name] : [];
    });

  /** Writes the step, and counts it toward the Stylist milestone as every wardrobe change does. */
  function commit(stored: string | null, closet: ClosetData, next: Outfit): boolean {
    const moved = step(closet, next);
    if (!moved) return false;
    write(CLOSET_KEY, withState(stored, moved, CLOSET_VERSION));
    const muse = read(MUSE_KEY);
    const changes = storedState(muse)['lookChanges'];
    try {
      if (typeof changes === 'number') write(MUSE_KEY, withState(muse, { lookChanges: changes + 1 }, MUSE_VERSION));
    } catch {
      // The change is made; only the Stylist milestone misses one count.
    }
    return true;
  }

  const readCloset = () => {
    const stored = read(CLOSET_KEY);
    return { stored, closet: parseCloset(storedState(stored), null, lookup) };
  };

  return {
    tryItem(query) {
      const matched = matchName(pickable, query, (i) => i.name);
      if (matched.kind === 'none') return { ok: false, error: 'not-found', items: pickable.map((i) => i.name) };
      if (matched.kind === 'several') return { ok: false, error: 'ambiguous', candidates: matched.values.map((i) => i.name) };
      const item = matched.value;
      if (item.unlock && !reachedAchievements(milestoneStats(read)).has(item.unlock)) {
        return { ok: false, error: 'locked', item: item.name, milestone: ACHIEVEMENTS.find((a) => a.id === item.unlock)?.name ?? 'a milestone' };
      }
      const { stored, closet } = readCloset();
      if (closet.current[item.slot]?.item === item.id) return { ok: true, item: item.name, changed: false, wearing: wearingNames(closet.current) };
      const next = wear(closet.current, item, item.variants[0]?.id ?? 'default', lookup);
      commit(stored, closet, next);
      return { ok: true, item: item.name, changed: true, wearing: wearingNames(next) };
    },
    wearSaved(query) {
      const { stored, closet } = readCloset();
      const byIdMatch = closet.saved.find((o) => o.id === query.trim());
      const matched = byIdMatch ? ({ kind: 'one', value: byIdMatch } as const) : matchName(closet.saved, query, (o) => o.name);
      if (matched.kind === 'none') return { ok: false, error: 'not-found', outfits: closet.saved.map((o) => o.name) };
      if (matched.kind === 'several') return { ok: false, error: 'ambiguous', candidates: matched.values.map((o) => o.name) };
      const next = sanitize(matched.value.outfit, lookup);
      const changed = commit(stored, closet, next);
      return { ok: true, outfit: matched.value.name, changed, wearing: wearingNames(changed ? next : closet.current) };
    },
  };
}
