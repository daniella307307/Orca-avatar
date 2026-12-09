import { DEFAULT_LOOK } from './catalog';
import { useMusePreferences } from './preferences';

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
    expect(s.environmentsVisited).toEqual(['midnight-loft', 'plum-studio']);
  });

  it('persists look changes and counts them toward milestones', () => {
    const before = useMusePreferences.getState().lookChanges;
    useMusePreferences.getState().updateLook({ outfit: 'jumpsuit', environment: 'celestial-terrace' });
    const saved = JSON.parse(localStorage.getItem('orca.muse.v1')!).state;
    expect(saved.look.outfit).toBe('jumpsuit');
    expect(saved.lookChanges).toBe(before + 1);
    expect(saved.environmentsVisited).toContain('celestial-terrace');
  });
});
