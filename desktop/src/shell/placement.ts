import type { Rect } from './settings';

/** Space between the companion and the screen edge when she opens in her default corner. */
export const EDGE_MARGIN = 24;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const contains = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

/** The work area a window belongs to: the one holding its centre, else one it overlaps. */
const displayOf = (rect: Rect, workAreas: readonly Rect[]): Rect | undefined =>
  workAreas.find((a) => contains(a, rect.x + rect.width / 2, rect.y + rect.height / 2)) ?? workAreas.find((a) => overlaps(a, rect));

/**
 * Where the companion opens. Where you left her, if that spot is still on a
 * connected display (pulled fully inside its work area, so a half-off-screen
 * drag comes back whole); otherwise the bottom-right corner of the primary display.
 */
export function placeCompanion(
  saved: { readonly x: number; readonly y: number } | null,
  size: { readonly width: number; readonly height: number },
  workAreas: readonly Rect[],
  primary: Rect,
): Rect {
  if (saved) {
    const rect = { ...saved, ...size };
    const home = displayOf(rect, workAreas);
    if (home) {
      return { ...size, x: clamp(rect.x, home.x, home.x + home.width - size.width), y: clamp(rect.y, home.y, home.y + home.height - size.height) };
    }
  }
  return { ...size, x: primary.x + primary.width - size.width - EDGE_MARGIN, y: primary.y + primary.height - size.height - EDGE_MARGIN };
}

/**
 * The expanded chat window. It grows up and to the left from the compact window's bottom-right
 * corner, since her default corner is bottom-right, and stays whole on that display.
 */
export function expandFrom(compact: Rect, size: { readonly width: number; readonly height: number }, workAreas: readonly Rect[], primary: Rect): Rect {
  const home = displayOf(compact, workAreas) ?? primary;
  const width = Math.min(size.width, home.width);
  const height = Math.min(size.height, home.height);
  const x = compact.x + compact.width - width;
  const y = compact.y + compact.height - height;
  return { width, height, x: clamp(x, home.x, home.x + home.width - width), y: clamp(y, home.y, home.y + home.height - height) };
}

/** The compact window that an expanded one at `expanded` collapses to: the bottom-right corner stays where it is. */
export const collapseTo = (expanded: Rect, size: { readonly width: number; readonly height: number }) => ({
  x: expanded.x + expanded.width - size.width,
  y: expanded.y + expanded.height - size.height,
});
