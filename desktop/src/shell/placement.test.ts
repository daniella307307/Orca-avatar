// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { collapseTo, EDGE_MARGIN, expandFrom, placeCompanion } from './placement';

const size = { width: 220, height: 340 };
const laptop = { x: 0, y: 32, width: 1920, height: 1168 };
const external = { x: 1920, y: 0, width: 2560, height: 1440 };

describe('companion placement', () => {
  it('opens in the bottom-right corner of the primary display the first time', () => {
    expect(placeCompanion(null, size, [laptop], laptop)).toEqual({ ...size, x: 1920 - 220 - EDGE_MARGIN, y: 32 + 1168 - 340 - EDGE_MARGIN });
  });

  it('returns to where you left her', () => {
    expect(placeCompanion({ x: 300, y: 200 }, size, [laptop, external], laptop)).toEqual({ ...size, x: 300, y: 200 });
    expect(placeCompanion({ x: 3000, y: 900 }, size, [laptop, external], laptop)).toEqual({ ...size, x: 3000, y: 900 });
  });

  it('pulls a half-off-screen position fully inside that display’s work area', () => {
    expect(placeCompanion({ x: 1800, y: 1100 }, size, [laptop], laptop)).toEqual({ ...size, x: 1920 - 220, y: 32 + 1168 - 340 });
    expect(placeCompanion({ x: -100, y: 0 }, size, [laptop], laptop)).toEqual({ ...size, x: 0, y: 32 });
  });

  it('falls back to the primary corner when her display is gone', () => {
    expect(placeCompanion({ x: 3000, y: 900 }, size, [laptop], laptop)).toEqual(placeCompanion(null, size, [laptop], laptop));
  });
});

describe('the expanded chat window', () => {
  const chat = { width: 380, height: 600 };

  it('grows up and to the left from her corner, and collapses back to it', () => {
    const compact = placeCompanion(null, size, [laptop], laptop);
    const open = expandFrom(compact, chat, [laptop], laptop);
    expect(open).toEqual({ ...chat, x: compact.x + 220 - 380, y: compact.y + 340 - 600 });
    expect(collapseTo(open, size)).toEqual({ x: compact.x, y: compact.y });
  });

  it('stays whole on her display when she sits near the top-left', () => {
    expect(expandFrom({ ...size, x: 2000, y: 10 }, chat, [laptop, external], laptop)).toEqual({ ...chat, x: 1920, y: 0 });
  });

  it('is never larger than the display', () => {
    const small = { x: 0, y: 0, width: 1024, height: 500 };
    expect(expandFrom({ ...size, x: 700, y: 100 }, chat, [small], small)).toEqual({ width: 380, height: 500, x: 540, y: 0 });
  });
});
