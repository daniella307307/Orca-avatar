import { ENVIRONMENT_COUNT, reachedAchievements, type MilestoneStats } from './achievements';
import { DEFAULT_LOOK, ENVIRONMENTS, parseLook } from './catalog';

const none: MilestoneStats = { modulesVisited: [], daysActive: [], interactions: [], lookChanges: 0, environmentsVisited: [] };

describe('look parsing', () => {
  it('keeps valid values', () => {
    const look = { ...DEFAULT_LOOK, hairColor: '#bfa2e8', pose: 'cute' };
    expect(parseLook(look)).toEqual(look);
  });

  it('replaces unknown or tampered values with defaults', () => {
    expect(parseLook({ hairColor: 'green', pose: 'dab', outfitColor: 'red', environment: 'plum-studio' })).toEqual({
      ...DEFAULT_LOOK,
      environment: 'plum-studio',
    });
    expect(parseLook(null)).toEqual(DEFAULT_LOOK);
  });
});

describe('achievements', () => {
  it('starts with nothing reached', () => {
    expect(reachedAchievements(none).size).toBe(0);
  });

  it('unlocks from exploration and play, never from task counts', () => {
    const reached = reachedAchievements({
      ...none,
      modulesVisited: ['home', 'tasks', 'library', 'muse'],
      interactions: ['orb', 'avatar'],
    });
    expect([...reached].sort()).toEqual(['explorer', 'first-hello', 'stargazer', 'world-traveler']);
  });

  it('asks collectors to visit every environment', () => {
    expect(ENVIRONMENT_COUNT).toBe(ENVIRONMENTS.length);
    const all = ENVIRONMENTS.map((e) => e.id);
    expect(reachedAchievements({ ...none, environmentsVisited: all }).has('collector')).toBe(true);
    expect(reachedAchievements({ ...none, environmentsVisited: all.slice(1) }).has('collector')).toBe(false);
  });
});
