import type { Pattern } from './recipe';

/**
 * Shader ids and default repeat sizes (metres) for each pattern. The shader switches on `id`. `span` is how many
 * `scale` units one full repeat of the pattern covers (a tartan sett is four), so wrapping can close on whole repeats.
 */
export const PATTERN_INFO: Record<Pattern, { id: number; scale: number; span: number }> = {
  solid: { id: 0, scale: 0.1, span: 1 },
  stripes: { id: 1, scale: 0.02, span: 1 },
  gingham: { id: 2, scale: 0.016, span: 1 },
  // A tartan sett is four scale units, so the default sett is 8 cm.
  plaid: { id: 3, scale: 0.02, span: 4 },
  polka: { id: 4, scale: 0.03, span: 1 },
  denim: { id: 5, scale: 0.0024, span: 1 },
  knit: { id: 6, scale: 0.006, span: 1 },
  satin: { id: 7, scale: 0.22, span: 1 },
  'floral-simple': { id: 8, scale: 0.06, span: 1 },
};

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (c: readonly number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const mixHex = (a: string, b: string, t: number) => {
  const [ca, cb] = [rgb(a), rgb(b)];
  return toHex(ca.map((v, i) => v + (cb[i]! - v) * t));
};

/**
 * The three colours a pattern can use, from a variant's `colors`. Missing ones
 * are derived from the base so a one-colour variant of a striped fabric still
 * shows its stripes: lighter on a dark base, deeper on a light one.
 */
export function fabricPalette(colors: readonly string[]): [string, string, string] {
  const base = colors[0] ?? '#ffffff';
  const [r, g, b] = rgb(base);
  const dark = (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;
  const second = colors[1] ?? mixHex(base, dark ? '#ffffff' : '#000000', dark ? 0.55 : 0.3);
  const third = colors[2] ?? mixHex(second, dark ? '#ffffff' : '#000000', 0.35);
  return [base, second, third];
}
