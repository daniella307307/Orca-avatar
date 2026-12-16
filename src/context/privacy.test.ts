import { describe, expect, it } from 'vitest';
import { DEFAULT_PRIVACY, describePause, isPaused, parsePrivacy, pauseEnd } from './privacy';

const NOON = new Date(2026, 11, 13, 12, 0).getTime();

describe('pauseEnd', () => {
  it('is an hour on, tomorrow at 08:00, or never', () => {
    expect(pauseEnd('hour', NOON)).toBe(NOON + 3_600_000);
    expect(pauseEnd('until-resumed', NOON)).toBe('resumed');
    expect(new Date(pauseEnd('tomorrow', NOON)!)).toEqual(new Date(2026, 11, 14, 8, 0));
  });

  it('is still the next day when asked just after midnight', () => {
    const lateNight = new Date(2026, 11, 13, 0, 30).getTime();
    expect(new Date(pauseEnd('tomorrow', lateNight)!)).toEqual(new Date(2026, 11, 14, 8, 0));
  });
});

describe('isPaused', () => {
  it('holds until the end, and for ever without one', () => {
    expect(isPaused(null, NOON)).toBe(false);
    expect(isPaused({ until: NOON + 1 }, NOON)).toBe(true);
    expect(isPaused({ until: NOON }, NOON)).toBe(false);
    expect(isPaused({ until: 'resumed' }, NOON + 1e12)).toBe(true);
  });
});

describe('parsePrivacy', () => {
  const MOST_PRIVATE = { modes: false, contextPause: { until: 'resumed' }, recording: false, recordingPause: { until: 'resumed' }, memoryPause: { until: 'resumed' }, guessMood: false, appCategory: false, vscode: false, unreadable: true };

  it('gives the defaults when nothing is stored', () => {
    expect(parsePrivacy(null)).toEqual(DEFAULT_PRIVACY);
    expect(DEFAULT_PRIVACY.unreadable).toBe(false);
  });

  it('takes the most private value of every setting it cannot read, and says it could not read them', () => {
    for (const raw of ['', 'oops', '[]', 'null', '{}']) expect(parsePrivacy(raw)).toEqual(MOST_PRIVATE);
  });

  it('keeps what it can read of a damaged value', () => {
    const damaged = { modes: 'no', contextPause: { until: 'x' }, recording: true, recordingPause: null, memoryPause: { until: 5 }, guessMood: 1 };
    expect(parsePrivacy(JSON.stringify(damaged))).toEqual({ ...MOST_PRIVATE, recording: true, recordingPause: null, memoryPause: { until: 5 } });
  });

  it('reads what main wrote', () => {
    const stored = { modes: false, contextPause: { until: 5 }, recording: false, recordingPause: { until: 'resumed' }, memoryPause: null, guessMood: false, appCategory: true, vscode: true, unreadable: false };
    expect(parsePrivacy(JSON.stringify(stored))).toEqual(stored);
    expect(parsePrivacy(JSON.stringify({ ...stored, unreadable: true }))).toEqual({ ...stored, unreadable: true });
  });
});

describe('the switches for the two extensions', () => {
  const before = { modes: true, contextPause: null, recording: true, recordingPause: null, memoryPause: null, guessMood: true, unreadable: false };

  it('start off, including for settings stored before they existed, which are not damaged for lacking them', () => {
    expect([DEFAULT_PRIVACY.appCategory, DEFAULT_PRIVACY.vscode]).toEqual([false, false]);
    expect(parsePrivacy(JSON.stringify(before))).toEqual({ ...before, appCategory: false, vscode: false });
  });

  it('fail closed when damaged', () => {
    expect(parsePrivacy(JSON.stringify({ ...before, appCategory: 'yes', vscode: 1 }))).toEqual({ ...before, appCategory: false, vscode: false, unreadable: true });
  });
});

describe('describePause', () => {
  it('names the end, or says until you resume', () => {
    expect(describePause({ until: 'resumed' }, NOON)).toBe('until you resume');
    expect(describePause({ until: NOON + 3_600_000 }, NOON)).toMatch(/^until \d{1,2}[:.]\d{2}/);
    expect(describePause({ until: new Date(2026, 11, 14, 8, 0).getTime() }, NOON)).toMatch(/^until \S+ \d{1,2}[:.]\d{2}/);
  });
});
