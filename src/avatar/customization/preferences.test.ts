import { DEFAULT_LOOK } from './catalog';
import { migratePreferences, parseLegacyOutfit, useMusePreferences } from './preferences';

describe('muse preferences', () => {
  it('sanitises tampered storage on load', async () => {
    localStorage.setItem(
      'orca.muse.v1',
      JSON.stringify({ state: { look: { skinTone: 'green', hairColor: '#bfa2e8' }, dock: 'up', floating: 'huge', environmentsVisited: ['moon', 'plum-studio'] }, version: 0 }),
    );
    await useMusePreferences.persist.rehydrate();
    const s = useMusePreferences.getState();
    expect(s.look).toEqual({ ...DEFAULT_LOOK, hairColor: '#bfa2e8' });
    expect(s.dock).toBe('right');
    expect(s.floating).toBe('compact');
    expect(s.environmentsVisited).toEqual(['pastel-atelier', 'plum-studio']);
  });

  it('persists look changes and counts them toward milestones', () => {
    const before = useMusePreferences.getState().lookChanges;
    useMusePreferences.getState().updateLook({ pose: 'power', environment: 'celestial-terrace' });
    const saved = JSON.parse(localStorage.getItem('orca.muse.v1')!).state;
    expect(saved.look.pose).toBe('power');
    expect(saved.lookChanges).toBe(before + 1);
    expect(saved.environmentsVisited).toContain('celestial-terrace');
  });

  it('moves v0 users into the pastel atelier once, keeping the rest of their look', async () => {
    localStorage.setItem(
      'orca.muse.v1',
      JSON.stringify({ state: { look: { pose: 'cute', environment: 'plum-studio' }, environmentsVisited: ['plum-studio'], lookChanges: 4 }, version: 0 }),
    );
    await useMusePreferences.persist.rehydrate();
    const s = useMusePreferences.getState();
    expect(s.look.environment).toBe('pastel-atelier');
    expect(s.look.pose).toBe('cute');
    expect(s.lookChanges).toBe(4);
    expect(s.environmentsVisited).toEqual(['plum-studio', 'pastel-atelier']);

    // A v1 user who later picks the old studio is left alone.
    useMusePreferences.getState().updateLook({ environment: 'plum-studio' });
    await useMusePreferences.persist.rehydrate();
    expect(useMusePreferences.getState().look.environment).toBe('plum-studio');
  });

  it('migration is a no-op for current versions and tolerates junk', () => {
    const v2 = { look: { environment: 'plum-studio' }, legacyOutfit: null };
    expect(migratePreferences(v2, 2)).toBe(v2);
    expect(migratePreferences(null, 0)).toBeNull();
    expect(migratePreferences({ look: 'x', environmentsVisited: 'y' }, 0)).toEqual({
      look: { environment: 'pastel-atelier' },
      environmentsVisited: ['pastel-atelier'],
      legacyOutfit: null,
    });
  });

  it('v1 → v2 sets the old clothing aside for the closet and drops it from the look', async () => {
    localStorage.setItem(
      'orca.muse.v1',
      JSON.stringify({
        state: { look: { outfit: 'jumpsuit', outfitColor: '#c3a8f0', jewelry: ['gold-hoops'], accessory: 'handbag', pose: 'cute' } },
        version: 1,
      }),
    );
    await useMusePreferences.persist.rehydrate();
    const s = useMusePreferences.getState();
    expect(s.legacyOutfit).toEqual({ outfitColor: '#c3a8f0', jewelry: ['gold-hoops'], accessory: 'handbag' });
    expect(s.look).toEqual({ ...DEFAULT_LOOK, pose: 'cute' });
    expect(parseLegacyOutfit({ pose: 'cute' })).toBeNull();
  });
});
