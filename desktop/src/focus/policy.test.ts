import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CHECK_INS, type CheckInSettings, type FocusState } from '../../../src/focus/model';
import { nextAction, nextCheckIn, nextEndLine, timing } from './policy';

// A zone with daylight saving, so the 23 and 25 hour days below are real.
beforeAll(() => {
  process.env['TZ'] = 'Europe/Berlin';
});

const MIN = 60_000;
const T = timing(MIN);
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const on = (startedAt: number, minutes: number | null): FocusState => ({ state: 'on', startedAt, endsAt: minutes === null ? null : startedAt + minutes * MIN });
const settings = (patch: Partial<CheckInSettings> = {}): CheckInSettings => ({ ...DEFAULT_CHECK_INS, ...patch });
const fresh = { givenToday: 0, lastSpokeAt: null, endAnnounced: false };

describe('nextCheckIn', () => {
  it('comes 60 minutes after the planned end', () => {
    const start = at(2026, 12, 14, 9);
    expect(nextCheckIn(on(start, 50), settings(), fresh, start, T)).toBe(start + 110 * MIN);
  });

  it('comes 90 minutes into a session with no end', () => {
    const start = at(2026, 12, 14, 9);
    expect(nextCheckIn(on(start, null), settings(), fresh, start, T)).toBe(start + 90 * MIN);
  });

  it('follows the last thing she said by at least 60 minutes', () => {
    const start = at(2026, 12, 14, 9);
    const spoken = { givenToday: 1, lastSpokeAt: at(2026, 12, 14, 11), endAnnounced: true };
    expect(nextCheckIn(on(start, 50), settings(), spoken, at(2026, 12, 14, 11, 5), T)).toBe(at(2026, 12, 14, 12));
  });

  it('is never set with no session, or with check-ins off', () => {
    const start = at(2026, 12, 14, 9);
    expect(nextCheckIn({ state: 'off' }, settings(), fresh, start, T)).toBeNull();
    expect(nextCheckIn(on(start, null), settings({ on: false }), fresh, start, T)).toBeNull();
  });

  it('waits out quiet hours that wrap midnight, and one check-in does not become several', () => {
    const start = at(2026, 12, 14, 21);
    // 21:00 + 90 min = 22:30, inside 22:00 to 08:00.
    expect(nextCheckIn(on(start, null), settings(), fresh, start, T)).toBe(at(2026, 12, 15, 8));
    // Early morning: the same morning.
    const early = at(2026, 12, 14, 2);
    expect(nextCheckIn(on(early, null), settings(), fresh, early, T)).toBe(at(2026, 12, 14, 8));
  });

  it('handles quiet hours that do not wrap, and none at all', () => {
    const start = at(2026, 12, 14, 11);
    const lunch = settings({ from: 12 * 60, to: 14 * 60 });
    expect(nextCheckIn(on(start, null), lunch, fresh, start, T)).toBe(at(2026, 12, 14, 14));
    expect(nextCheckIn(on(start, null), settings({ from: 0, to: 0 }), fresh, start, T)).toBe(start + 90 * MIN);
  });

  it('stops at the daily limit until the next local day, then waits for quiet hours to end', () => {
    const start = at(2026, 12, 14, 9);
    const now = at(2026, 12, 14, 12);
    const spoken = { givenToday: 2, lastSpokeAt: at(2026, 12, 14, 11), endAnnounced: true };
    expect(nextCheckIn(on(start, null), settings(), spoken, now, T)).toBe(at(2026, 12, 15, 8));
    expect(nextCheckIn(on(start, null), settings({ perDay: 3 }), spoken, now, T)).toBe(at(2026, 12, 14, 12));
  });

  it('waits for a snooze, and ignores one that has ended', () => {
    const start = at(2026, 12, 14, 9);
    const snoozed = settings({ snoozedUntil: at(2026, 12, 14, 15) });
    expect(nextCheckIn(on(start, null), snoozed, fresh, start, T)).toBe(at(2026, 12, 14, 15));
    expect(nextCheckIn(on(start, null), settings({ snoozedUntil: start - MIN }), fresh, start, T)).toBe(start + 90 * MIN);
  });

  it('ends the day at local midnight on a 23 hour day', () => {
    // Spring forward: 2026-03-29 has 23 hours, so from 01:00 the limit resets 22 hours later, not 23.
    const start = at(2026, 3, 29, 0, 30);
    const now = at(2026, 3, 29, 1);
    const spoken = { givenToday: 2, lastSpokeAt: now, endAnnounced: true };
    const next = nextCheckIn(on(start, null), settings({ from: 0, to: 0 }), spoken, now, T)!;
    expect(next).toBe(at(2026, 3, 30, 0));
    expect((next - now) / (60 * MIN)).toBe(22);
  });

  it('ends the day at local midnight on a 25 hour day', () => {
    // Fall back: 2026-10-25 has 25 hours, so from 01:00 the limit resets 24 hours later, not 23.
    const start = at(2026, 10, 25, 0, 30);
    const now = at(2026, 10, 25, 1);
    const spoken = { givenToday: 2, lastSpokeAt: now, endAnnounced: true };
    const next = nextCheckIn(on(start, null), settings({ from: 0, to: 0 }), spoken, now, T)!;
    expect(next).toBe(at(2026, 10, 26, 0));
    expect((next - now) / (60 * MIN)).toBe(24);
  });

  it('puts quiet hours ending at 08:00 at 08:00 local on a day the clocks change', () => {
    const start = at(2026, 3, 28, 22);
    expect(nextCheckIn(on(start, null), settings(), fresh, start, T)).toBe(at(2026, 3, 29, 8));
  });

  it('holds an overdue check-in until quiet hours end, when they hold now', () => {
    const endLineShownAt = at(2026, 12, 14, 20, 50);
    const wakesAt = at(2026, 12, 15, 7);
    const spoken = { givenToday: 0, lastSpokeAt: endLineShownAt, endAnnounced: true };
    expect(nextCheckIn(on(at(2026, 12, 14, 20), 50), settings(), spoken, wakesAt, T)).toBe(at(2026, 12, 15, 8));
  });

  it('lets an overdue check-in come now outside quiet hours', () => {
    const now = at(2026, 12, 14, 10, 30);
    expect(nextCheckIn(on(at(2026, 12, 14, 8), null), settings(), fresh, now, T)).toBeLessThanOrEqual(now);
  });
});

describe('nextEndLine and nextAction', () => {
  it('shows the planned end once, and never for a session with no end', () => {
    const start = at(2026, 12, 14, 9);
    expect(nextEndLine(on(start, 25), fresh)).toBe(start + 25 * MIN);
    expect(nextEndLine(on(start, 25), { endAnnounced: true })).toBeNull();
    expect(nextEndLine(on(start, null), fresh)).toBeNull();
  });

  it('shows the end line in quiet hours, past the limit and while snoozed', () => {
    const start = at(2026, 12, 14, 22, 30);
    const s = settings({ perDay: 1, snoozedUntil: start + 600 * MIN });
    const spoken = { ...fresh, givenToday: 1 };
    expect(nextAction(on(start, 25), s, spoken, start, T)).toEqual({ at: start + 25 * MIN, kind: 'end' });
  });

  it('does not offer the end line again once announced, and moves on to the check-in', () => {
    const start = at(2026, 12, 14, 9);
    const spoken = { givenToday: 0, lastSpokeAt: start + 25 * MIN, endAnnounced: true };
    expect(nextAction(on(start, 25), settings(), spoken, start + 26 * MIN, T)).toEqual({ at: start + 85 * MIN, kind: 'check-in' });
  });

  it('has nothing to do with no session', () => {
    expect(nextAction({ state: 'off' }, settings(), fresh, 0, T)).toBeNull();
  });
});

describe('timing', () => {
  it('scales every wait by the length of a minute', () => {
    expect(timing(100)).toEqual({ afterEnd: 6000, noEnd: 9000, gap: 6000 });
  });
});
