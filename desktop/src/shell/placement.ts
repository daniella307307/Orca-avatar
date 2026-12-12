import type { Rect } from './settings';

/** Space between the companion and the screen edge when she opens in her default corner. */
export const EDGE_MARGIN = 24;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const contains = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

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
    const home = workAreas.find((a) => contains(a, rect.x + size.width / 2, rect.y + size.height / 2)) ?? workAreas.find((a) => overlaps(a, rect));
    if (home) {
      return { ...size, x: clamp(rect.x, home.x, home.x + home.width - size.width), y: clamp(rect.y, home.y, home.y + home.height - size.height) };
    }
  }
  return { ...size, x: primary.x + primary.width - size.width - EDGE_MARGIN, y: primary.y + primary.height - size.height - EDGE_MARGIN };
}
