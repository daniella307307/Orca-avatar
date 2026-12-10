import { parseRecipe, RIGID_KINDS, SHELL_DEFAULTS } from './recipe';

describe('parseRecipe', () => {
  it('fills defaults for a minimal shell', () => {
    const r = parseRecipe({ shape: 'shell', regions: ['chest', 'chest', 'belly'] });
    expect(r).toMatchObject({ shape: 'shell', regions: ['chest', 'belly'], sleeve: SHELL_DEFAULTS.sleeve, fabric: { pattern: 'solid' } });
  });

  it('parses every shape from a minimal example', () => {
    expect(parseRecipe({ shape: 'skirt' })).toMatchObject({ shape: 'skirt', length: 'mini', pleats: 0 });
    expect(parseRecipe({ shape: 'outer' })).toMatchObject({ shape: 'outer', collar: 'notch', hood: false });
    expect(parseRecipe({ shape: 'shoe', heel: 'stiletto', shaft: 'ankle' })).toMatchObject({ shape: 'shoe', heel: 'stiletto', shaft: 'ankle' });
    expect(parseRecipe({ shape: 'rigid', kind: 'beret' })).toMatchObject({ shape: 'rigid', kind: 'beret', size: 1 });
    const gown = parseRecipe({ shape: 'composite', parts: [{ shape: 'shell', regions: ['chest'] }, { shape: 'skirt', length: 'floor' }] });
    expect(gown).toMatchObject({ shape: 'composite' });
    expect(gown?.shape === 'composite' && gown.parts.map((p) => p.shape)).toEqual(['shell', 'skirt']);
  });

  it('parses a fabric with a pattern scale', () => {
    expect(parseRecipe({ shape: 'skirt', fabric: { pattern: 'plaid', scale: 0.05 } })).toMatchObject({ fabric: { pattern: 'plaid', scale: 0.05 } });
  });

  it('knows every rigid kind', () => {
    for (const kind of RIGID_KINDS) expect(parseRecipe({ shape: 'rigid', kind }), kind).not.toBeNull();
  });

  it.each([
    ['not an object', 'shell'],
    ['null', null],
    ['an array', []],
    ['unknown shape', { shape: 'cape' }],
    ['the old placeholder shape', { shape: 'base-layer', params: {} }],
    ['shell with no regions', { shape: 'shell' }],
    ['shell with empty regions', { shape: 'shell', regions: [] }],
    ['shell with an unknown region', { shape: 'shell', regions: ['chest', 'elbow'] }],
    ['shell with a bad sleeve', { shape: 'shell', regions: ['chest'], sleeve: 'bishop' }],
    ['shell with an out-of-range offset', { shape: 'shell', regions: ['chest'], offset: 5 }],
    ['shell with a NaN offset', { shape: 'shell', regions: ['chest'], offset: Number.NaN }],
    ['shell with a string offset', { shape: 'shell', regions: ['chest'], offset: '0.01' }],
    ['shell with a bad neckline', { shape: 'shell', regions: ['chest'], neckline: { depth: -1 } }],
    ['bad fabric pattern', { shape: 'skirt', fabric: { pattern: 'paisley' } }],
    ['bad fabric scale', { shape: 'skirt', fabric: { pattern: 'plaid', scale: 0 } }],
    ['skirt with fractional pleats', { shape: 'skirt', pleats: 2.5 }],
    ['skirt with a bad length', { shape: 'skirt', length: 'micro' }],
    ['outer with a non-boolean hood', { shape: 'outer', hood: 'yes' }],
    ['outer with a bad collar', { shape: 'outer', collar: 'ruff' }],
    ['shoe with a bad heel', { shape: 'shoe', heel: 'kitten' }],
    ['rigid with no kind', { shape: 'rigid' }],
    ['rigid with an unknown kind', { shape: 'rigid', kind: 'fedora' }],
    ['rigid with a huge size', { shape: 'rigid', kind: 'beret', size: 40 }],
    ['composite with no parts', { shape: 'composite', parts: [] }],
    ['composite containing a shoe', { shape: 'composite', parts: [{ shape: 'shoe' }] }],
    ['composite containing a composite', { shape: 'composite', parts: [{ shape: 'composite', parts: [{ shape: 'skirt' }] }] }],
    ['composite with a malformed part', { shape: 'composite', parts: [{ shape: 'skirt', length: 'micro' }] }],
  ])('rejects %s', (_label, raw) => {
    expect(parseRecipe(raw)).toBeNull();
  });
});
