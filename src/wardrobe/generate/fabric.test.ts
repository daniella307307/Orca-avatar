import { fabricPalette, PATTERN_INFO } from './fabric';
import { PATTERNS } from './recipe';

describe('fabric', () => {
  it('has a unique shader id and a positive scale for every pattern', () => {
    expect(new Set(PATTERNS.map((p) => PATTERN_INFO[p].id)).size).toBe(PATTERNS.length);
    for (const p of PATTERNS) expect(PATTERN_INFO[p].scale).toBeGreaterThan(0);
  });

  it('keeps given colours and derives missing ones from the base', () => {
    expect(fabricPalette(['#112233', '#445566', '#778899'])).toEqual(['#112233', '#445566', '#778899']);
    const [base, second, third] = fabricPalette(['#202020']);
    expect(base).toBe('#202020');
    expect(second).not.toBe(base);
    expect(third).not.toBe(second);
    expect(parseInt(second.slice(1, 3), 16)).toBeGreaterThan(0x20); // lighter than a dark base
    expect(parseInt(fabricPalette(['#f0f0f0'])[1].slice(1, 3), 16)).toBeLessThan(0xf0); // deeper than a light base
  });
});
