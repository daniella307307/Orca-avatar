import { ENVIRONMENTS } from '../customization/catalog';
import { PALETTES, type Palette } from './palettes';

const HEX = /^#[0-9a-f]{6}$/i;
const colours = (p: Palette): string[] => [
  p.floor, p.floorAlt, p.wall, p.wallTrim, p.rug, p.accent, p.accentSoft, p.glow, p.metal,
  ...Object.values(p.sky), ...Object.values(p.light), ...p.fabric,
];
const luminance = (hex: string) => {
  const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  const [r, g, b] = [channel(1), channel(3), channel(5)] as const;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('world palettes', () => {
  it('has exactly one valid palette per environment', () => {
    expect(Object.keys(PALETTES).sort()).toEqual(ENVIRONMENTS.map((e) => e.id).sort());
    for (const p of Object.values(PALETTES)) for (const c of colours(p)) expect(c).toMatch(HEX);
  });

  it('keeps every room pastel: walls and floors are light', () => {
    for (const [id, p] of Object.entries(PALETTES)) {
      for (const surface of [p.floor, p.wall, p.rug, p.accentSoft]) {
        expect(luminance(surface), `${id} ${surface}`).toBeGreaterThan(0.6);
      }
    }
  });
});
