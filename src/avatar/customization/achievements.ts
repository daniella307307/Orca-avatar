/**
 * Milestones reward exploring ORCA and Muse herself. None of them count
 * clinical work, tasks or time-on-task: progression is about play, not output.
 */
export interface MilestoneStats {
  readonly modulesVisited: readonly string[];
  readonly daysActive: readonly string[];
  readonly interactions: readonly string[];
  readonly lookChanges: number;
  readonly environmentsVisited: readonly string[];
}

export interface Achievement {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly reached: (s: MilestoneStats) => boolean;
  readonly progress: (s: MilestoneStats) => [number, number];
}

const count = (id: string, name: string, description: string, goal: number, measure: (s: MilestoneStats) => number) =>
  ({
    id,
    name,
    description,
    reached: (s: MilestoneStats) => measure(s) >= goal,
    progress: (s: MilestoneStats) => [Math.min(measure(s), goal), goal] as [number, number],
  }) as const;

/** Kept literal: importing the catalog here would make the unlock types circular. A test pins it to `ENVIRONMENTS.length`. */
export const ENVIRONMENT_COUNT = 4;

export const ACHIEVEMENTS = [
  count('first-hello', 'First hello', 'Say hi to Muse by tapping her.', 1, (s) => (s.interactions.includes('avatar') ? 1 : 0)),
  count('world-traveler', 'World traveler', 'Step into the Muse world.', 1, (s) => (s.modulesVisited.includes('muse') ? 1 : 0)),
  count('explorer', 'Explorer', 'Visit four different ORCA areas.', 4, (s) => s.modulesVisited.length),
  count('stylist', 'Stylist', 'Change her look five times.', 5, (s) => s.lookChanges),
  count('stargazer', 'Stargazer', 'Gaze into the star orb.', 1, (s) => (s.interactions.includes('orb') ? 1 : 0)),
  count('collector', 'Collector', 'Visit every environment.', ENVIRONMENT_COUNT, (s) => s.environmentsVisited.length),
  count('regular', 'Regular', 'Open ORCA on seven different days.', 7, (s) => s.daysActive.length),
] as const satisfies readonly Achievement[];

export type AchievementId = (typeof ACHIEVEMENTS)[number]['id'];

export function reachedAchievements(stats: MilestoneStats): ReadonlySet<AchievementId> {
  return new Set(ACHIEVEMENTS.filter((a) => a.reached(stats)).map((a) => a.id));
}
