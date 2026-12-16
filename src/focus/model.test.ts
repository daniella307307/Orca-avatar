import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECK_INS, focusLabel, parseCheckInPatch, parseCheckIns, parseFocus, parseFocusInput, parseFocusLine, serializeCheckIns, serializeFocus, type FocusOn } from './model';

const MIN = 60_000;

describe('parseFocus', () => {
  it('reads what it wrote', () => {
    const on = { state: 'on', startedAt: 1000, endsAt: 1000 + 25 * MIN } as const;
    expect(parseFocus(serializeFocus(on))).toEqual(on);
    expect(parseFocus(serializeFocus({ state: 'on', startedAt: 1000, endsAt: null }))).toEqual({ state: 'on', startedAt: 1000, endsAt: null });
    expect(parseFocus(serializeFocus({ state: 'off' }))).toEqual({ state: 'off' });
  });

  it('fails safe to no session when a value is missing or damaged', () => {
    for (const raw of [null, '', '{', '[]', '"on"', '{"state":"on"}', '{"state":"on","startedAt":"1"}', '{"state":"on","startedAt":1}', '{"state":"on","startedAt":5,"endsAt":3}']) {
      expect(parseFocus(raw)).toEqual({ state: 'off' });
    }
  });

  it('refuses a session longer than the longest one that can be started', () => {
    expect(parseFocus(JSON.stringify({ state: 'on', startedAt: 0, endsAt: 181 * MIN }))).toEqual({ state: 'off' });
  });
});

describe('parseFocusInput', () => {
  it('takes whole minutes from 5 to 180, or null for no end', () => {
    expect(parseFocusInput(25)).toEqual({ minutes: 25 });
    expect(parseFocusInput(5)).toEqual({ minutes: 5 });
    expect(parseFocusInput(180)).toEqual({ minutes: 180 });
    expect(parseFocusInput(null)).toEqual({ minutes: null });
  });

  it('refuses everything else, so a crafted request cannot start a session of years', () => {
    for (const raw of [4, 181, 525_600, 1.5, -25, Number.NaN, Infinity, '25', undefined, {}, [25], true]) expect(parseFocusInput(raw)).toBeNull();
  });
});

describe('parseCheckIns', () => {
  it('starts on, twice a day, quiet from 22:00 to 08:00', () => {
    expect(parseCheckIns(null)).toEqual({ on: true, perDay: 2, from: 1320, to: 480, snoozedUntil: null, unreadable: false });
  });

  it('reads what main wrote', () => {
    const stored = { on: true, perDay: 3, from: 60, to: 90, snoozedUntil: 5, unreadable: false };
    expect(parseCheckIns(JSON.stringify(stored))).toEqual(stored);
    expect(parseCheckIns(serializeCheckIns(DEFAULT_CHECK_INS))).toEqual(DEFAULT_CHECK_INS);
  });

  it('turns check-ins off when any of it cannot be read, says so, and keeps what it can read', () => {
    for (const raw of ['{', '[]', 'null', '{}']) expect(parseCheckIns(raw)).toEqual({ ...DEFAULT_CHECK_INS, on: false, unreadable: true });
    expect(parseCheckIns(JSON.stringify({ on: true, perDay: 3, from: 61, to: 90, snoozedUntil: null }))).toEqual({ on: false, perDay: 3, from: 1320, to: 90, snoozedUntil: null, unreadable: true });
  });
});

describe('parseCheckInPatch', () => {
  it('takes only offered values', () => {
    expect(parseCheckInPatch({ on: false, perDay: 3, from: 30, to: 1410 })).toEqual({ on: false, perDay: 3, from: 30, to: 1410 });
    expect(parseCheckInPatch({ perDay: 1000, from: 45, to: 1440, on: 'x', snoozedUntil: Infinity, extra: 1 })).toEqual({});
    expect(parseCheckInPatch(null)).toEqual({});
  });
});

describe('focusLabel', () => {
  const session = (endsAt: number | null): FocusOn => ({ state: 'on', startedAt: 0, endsAt });
  it('says the time left, rounded up, then the time over', () => {
    expect(focusLabel(session(18 * MIN), 0)).toBe('18 min left');
    expect(focusLabel(session(18 * MIN), 30_000)).toBe('18 min left');
    expect(focusLabel(session(18 * MIN), 18 * MIN)).toBe('Time is up');
    expect(focusLabel(session(18 * MIN), 30 * MIN)).toBe('12 min over');
    expect(focusLabel(session(null), 99 * MIN)).toBe('Until you stop');
  });
});

describe('parseFocusLine', () => {
  it('reads a line and nothing else', () => {
    expect(parseFocusLine('{"id":1,"kind":"end","text":"Time!","session":9}')).toEqual({ id: 1, kind: 'end', text: 'Time!', session: 9 });
    expect(parseFocusLine('{"id":1,"kind":"nag","text":"x","session":9}')).toBeNull();
    expect(parseFocusLine(null)).toBeNull();
  });
});
