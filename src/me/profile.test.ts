import { DEFAULT_PROFILE, displayTwinName, LIMITS, parseProfile, useProfile } from './profile';

describe('parseProfile', () => {
  it('gives defaults for junk', () => {
    for (const junk of [null, undefined, 'x', 42, [], { vibe: 'nope', favorites: 7, name: 3 }]) {
      expect(parseProfile(junk)).toEqual(DEFAULT_PROFILE);
    }
  });

  it('keeps valid fields and drops unknown ones', () => {
    const p = parseProfile({ name: 'Ada', vibe: 'cozy', favorites: { song: 'La la', pet: 'cat' }, extra: 1 });
    expect(p.name).toBe('Ada');
    expect(p.vibe).toBe('cozy');
    expect(p.favorites).toEqual({ colour: '', song: 'La la', snack: '', place: '' });
    expect(p).not.toHaveProperty('extra');
  });

  it('caps string lengths', () => {
    const long = 'x'.repeat(1000);
    const p = parseProfile({ name: long, twinName: long, about: long, favorites: { colour: long } });
    expect(p.name).toHaveLength(LIMITS.name);
    expect(p.twinName).toHaveLength(LIMITS.twinName);
    expect(p.about).toHaveLength(LIMITS.about);
    expect(p.favorites.colour).toHaveLength(LIMITS.favorite);
  });
});

describe('profile store', () => {
  beforeEach(() => useProfile.setState(DEFAULT_PROFILE));

  it('sanitizes updates and favourites', () => {
    useProfile.getState().update({ name: 'y'.repeat(100), vibe: 'bogus' as never });
    expect(useProfile.getState().name).toHaveLength(LIMITS.name);
    expect(useProfile.getState().vibe).toBe('dreamy');
    useProfile.getState().setFavorite('snack', 'mochi');
    expect(useProfile.getState().favorites.snack).toBe('mochi');
  });

  it('keeps the default twin name while the field is blank', () => {
    useProfile.getState().update({ twinName: '  ' });
    expect(displayTwinName(useProfile.getState())).toBe('Muse');
  });
});
