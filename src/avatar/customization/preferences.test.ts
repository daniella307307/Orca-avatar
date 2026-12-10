import { DEFAULT_LOOK } from './catalog';
import { migratePreferences, useMusePreferences } from './preferences';

describe('muse preferences', () => {
  it('sanitises tampered storage on load', async () => {
    localStorage.setItem(
      'orca.muse.v1',
      JSON.stringify({ state: { look: { outfit: 'nothing', hair: 'sleek-bun' }, dock: 'up', floating: 'huge', environmentsVisited: ['moon', 'plum-studio'] }, version: 0 }),
    );
    await useMusePreferences.persist.rehydrate();
    const s = useMusePreferences.getState();
    expect(s.look).toEqual({ ...DEFAULT_LOOK, hair: 'sleek-bun' });
    expect(s.dock).toBe('right');
    expect(s.floating).toBe('compact');
    expect(s.environmentsVisited).toEqual(['pastel-atelier', 'plum-studio']);
  });

  it('persists look changes and counts them toward milestones', () => {
    const before = useMusePreferences.getState().lookChanges;
    useMusePreferences.getState().updateLook({ outfit: 'jumpsuit', environment: 'celestial-terrace' });
    const saved = JSON.parse(localStorage.getItem('orca.muse.v1')!).state;
    expect(saved.look.outfit).toBe('jumpsuit');
    expect(saved.lookChanges).toBe(before + 1);
    expect(saved.environmentsVisited).toContain('celestial-terrace');
  });

  it('moves v0 users into the pastel atelier once, keeping the rest of their look', async () => {
    localStorage.setItem(
      'orca.muse.v1',
      JSON.stringify({ state: { look: { hair: 'sleek-bun', environment: 'plum-studio' }, environmentsVisited: ['plum-studio'], lookChanges: 4 }, version: 0 }),
    );
    await useMusePreferences.persist.rehydrate();
    const s = useMusePreferences.getState();
    expect(s.look.environment).toBe('pastel-atelier');
    expect(s.look.hair).toBe('sleek-bun');
    expect(s.lookChanges).toBe(4);
    expect(s.environmentsVisited).toEqual(['plum-studio', 'pastel-atelier']);

    // A v1 user who later picks the old studio is left alone.
    useMusePreferences.getState().updateLook({ environment: 'plum-studio' });
    await useMusePreferences.persist.rehydrate();
    expect(useMusePreferences.getState().look.environment).toBe('plum-studio');
  });

  it('migration is a no-op for current versions and tolerates junk', () => {
    const v1 = { look: { environment: 'plum-studio' } };
    expect(migratePreferences(v1, 1)).toBe(v1);
    expect(migratePreferences(null, 0)).toBeNull();
    expect(migratePreferences({ look: 'x', environmentsVisited: 'y' }, 0)).toEqual({
      look: { environment: 'pastel-atelier' },
      environmentsVisited: ['pastel-atelier'],
    });
  });
});
