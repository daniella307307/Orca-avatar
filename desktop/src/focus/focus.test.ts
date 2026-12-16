import { describe, expect, it, vi } from 'vitest';
import { CHECK_INS_KEY, FOCUS_KEY, FOCUS_LINE_KEY, parseCheckIns, parseFocus, parseFocusLine } from '../../../src/focus/model';
import { openDatabase, type Database } from '../state/db';
import { CHECK_IN_LINES, createFocus, END_LINE, parseMinuteMs, RUNTIME_KEY, type FocusDeps } from './focus';

const MIN = 60_000;
const START = new Date(2026, 11, 14, 9, 10).getTime();

function setup(over: Partial<FocusDeps> & { db?: Database } = {}) {
  const db = over.db ?? openDatabase(':memory:');
  let now = START;
  const publish = vi.fn((key: string, value: string) => db.kv.set(key, value));
  const say = vi.fn();
  const record = vi.fn();
  const changed = vi.fn();
  const focus = createFocus({ kv: db.kv, publish, say, record, changed, clock: () => now, ...over });
  return { db, focus, publish, say, record, changed, tick: (ms: number) => (now += ms), restart: () => createFocus({ kv: db.kv, publish, say, record, changed, clock: () => now, ...over }) };
}

describe('starting and ending', () => {
  it('starts off', () => {
    expect(setup().focus.state()).toEqual({ state: 'off' });
  });

  it('starts a timed session, publishes it, logs it with its source and says so', () => {
    const { focus, publish, record, say, db } = setup();
    focus.start(50, 'tray');
    expect(focus.state()).toEqual({ state: 'on', startedAt: START, endsAt: START + 50 * MIN });
    expect(parseFocus(db.kv.get(FOCUS_KEY))).toEqual(focus.state());
    expect(publish).toHaveBeenCalledWith(FOCUS_KEY, expect.any(String));
    expect(record).toHaveBeenCalledWith('start', 'tray');
    expect(say).toHaveBeenCalledWith('Focus for 50 minutes, I’ll keep time ✦');
  });

  it('starts one with no end', () => {
    const { focus, say } = setup();
    focus.start(null, 'companion');
    expect(focus.state()).toEqual({ state: 'on', startedAt: START, endsAt: null });
    expect(say).toHaveBeenCalledWith('Focus until you stop, I’m here ✦');
  });

  it('replaces a running session', () => {
    const { focus, tick } = setup();
    focus.start(25, 'tray');
    tick(5 * MIN);
    focus.start(90, 'tool');
    expect(focus.state()).toEqual({ state: 'on', startedAt: START + 5 * MIN, endsAt: START + 95 * MIN });
  });

  it('ends, logs it, and does nothing when none runs', () => {
    const { focus, record, say } = setup();
    focus.end('tray');
    expect(record).not.toHaveBeenCalled();
    expect(say).not.toHaveBeenCalled();
    focus.start(25, 'tray');
    focus.end('world');
    expect(focus.state()).toEqual({ state: 'off' });
    expect(record).toHaveBeenLastCalledWith('end', 'world');
    expect(record).toHaveBeenCalledTimes(2);
  });

  it('counts minutes by the length of a minute it was given', () => {
    const { focus } = setup({ minuteMs: 100 });
    focus.start(25, 'tray');
    expect(focus.state()).toEqual({ state: 'on', startedAt: START, endsAt: START + 2500 });
    expect(focus.note()).toEqual({ startedAt: START, minutes: 25, left: 25 });
  });
});

describe('her note', () => {
  it('says the planned minutes and how many are left, or none for no end, and nothing with no session', () => {
    const { focus, tick } = setup();
    expect(focus.note()).toBeNull();
    focus.start(50, 'tray');
    tick(30 * MIN);
    expect(focus.note()).toEqual({ startedAt: START, minutes: 50, left: 20 });
    tick(30 * MIN);
    expect(focus.note()).toEqual({ startedAt: START, minutes: 50, left: -10 });
    focus.start(null, 'tray');
    expect(focus.note()).toEqual({ startedAt: START + 60 * MIN, minutes: null, left: null });
  });
});

describe('what she says', () => {
  it('records a planned-end line without counting it, and a check-in against the day', () => {
    const { focus, tick } = setup();
    focus.start(25, 'tray');
    tick(25 * MIN);
    const end = focus.speak('end', START + 25 * MIN);
    expect(end).toMatchObject({ kind: 'end', text: END_LINE, session: START });
    expect(focus.spoken(START + 25 * MIN)).toEqual({ givenToday: 0, lastSpokeAt: START + 25 * MIN, endAnnounced: true });
    const checkIn = focus.speak('check-in', START + 85 * MIN);
    expect(CHECK_IN_LINES).toContain(checkIn.text);
    expect(focus.spoken(START + 85 * MIN)).toEqual({ givenToday: 1, lastSpokeAt: START + 85 * MIN, endAnnounced: true });
  });

  it('counts the next local day from zero', () => {
    const { focus } = setup();
    focus.start(null, 'tray');
    focus.speak('check-in', START);
    expect(focus.spoken(START).givenToday).toBe(1);
    expect(focus.spoken(START + 24 * 60 * MIN).givenToday).toBe(0);
  });

  it('puts her line up for answering and takes it down with the session', () => {
    const { focus, db } = setup();
    focus.start(25, 'tray');
    const line = focus.speak('end', START + 25 * MIN);
    expect(parseFocusLine(db.kv.get(FOCUS_LINE_KEY))).toEqual(line);
    focus.end('tray');
    expect(parseFocusLine(db.kv.get(FOCUS_LINE_KEY))).toBeNull();
  });

  it('is never spoken for a session that is not running', () => {
    expect(() => setup().focus.speak('end', START)).toThrow();
  });
});

describe('answering her line', () => {
  const running = () => {
    const s = setup();
    s.focus.start(25, 'tray');
    s.tick(25 * MIN);
    return { ...s, line: s.focus.speak('end', START + 25 * MIN) };
  };

  it('Take a break ends the session, logged from where it was pressed', () => {
    const { focus, line, record } = running();
    focus.respond(line.id, 'take-a-break', 'companion');
    expect(focus.state()).toEqual({ state: 'off' });
    expect(record).toHaveBeenLastCalledWith('end', 'companion');
  });

  it('Keep going leaves the session running and takes the line down', () => {
    const { focus, line } = running();
    focus.respond(line.id, 'keep-going', 'companion');
    expect(focus.state().state).toBe('on');
    expect(focus.line()).toBeNull();
  });

  it('No more today holds check-ins until tomorrow morning', () => {
    const { focus } = running();
    const checkIn = focus.speak('check-in', START + 85 * MIN);
    focus.respond(checkIn.id, 'no-more-today', 'notice');
    expect(focus.settings().snoozedUntil).toBe(new Date(2026, 11, 15, 8).getTime());
    expect(focus.line()).toBeNull();
  });

  it('takes only an answer the showing line offers: the planned end has no No more today', () => {
    const { focus, line } = running();
    focus.respond(line.id, 'no-more-today', 'notice');
    expect(focus.line()).toEqual(line);
    expect(focus.settings().snoozedUntil).toBeNull();
  });

  it('ignores a stale button: a line already answered, replaced, or about a session that ended', () => {
    const { focus, line } = running();
    focus.respond(line.id, 'keep-going', 'companion');
    focus.respond(line.id, 'take-a-break', 'notice');
    expect(focus.state().state).toBe('on');
    const next = focus.speak('check-in', START + 90 * MIN);
    focus.respond(line.id, 'take-a-break', 'notice');
    expect(focus.state().state).toBe('on');
    focus.respond(next.id, 'take-a-break', 'notice');
    expect(focus.state().state).toBe('off');
  });
});

describe('the check-in settings', () => {
  it('start on, and change one field at a time', () => {
    const { focus, db } = setup();
    expect(focus.settings()).toMatchObject({ on: true, perDay: 2, from: 22 * 60, to: 8 * 60 });
    focus.setCheckIns({ perDay: 3 });
    focus.setCheckIns({ from: 60 });
    expect(parseCheckIns(db.kv.get(CHECK_INS_KEY))).toMatchObject({ on: true, perDay: 3, from: 60, to: 8 * 60 });
  });

  it('does not publish a change that changes nothing', () => {
    const { focus, publish } = setup();
    focus.setCheckIns({ on: true });
    expect(publish.mock.calls.filter(([key]) => key === CHECK_INS_KEY)).toHaveLength(0);
  });

  it('snoozes for an hour, until the next morning, and resumes', () => {
    const { focus } = setup();
    focus.snooze('hour');
    expect(focus.settings().snoozedUntil).toBe(START + 60 * MIN);
    focus.snooze('tomorrow');
    expect(focus.settings().snoozedUntil).toBe(new Date(2026, 11, 15, 8).getTime());
    focus.snooze('resume');
    expect(focus.settings().snoozedUntil).toBeNull();
  });

  it('takes tomorrow morning to be the next day, even just after midnight, as the privacy pauses do', () => {
    const { focus, tick } = setup();
    tick(new Date(2026, 11, 15, 0, 30).getTime() - START);
    focus.snooze('tomorrow');
    expect(focus.settings().snoozedUntil).toBe(new Date(2026, 11, 16, 8).getTime());
  });
});

describe('a restart', () => {
  it('keeps the running session, today\'s count and the end line already shown', () => {
    const { focus, restart, tick } = setup();
    focus.start(25, 'tray');
    tick(25 * MIN);
    focus.speak('end', START + 25 * MIN);
    tick(60 * MIN);
    focus.speak('check-in', START + 85 * MIN);
    const again = restart();
    expect(again.state()).toEqual(focus.state());
    expect(again.spoken(START + 85 * MIN)).toEqual({ givenToday: 1, lastSpokeAt: START + 85 * MIN, endAnnounced: true });
  });

  it('drops the open question: a line is not kept across a restart', () => {
    const { focus, restart } = setup();
    focus.start(25, 'tray');
    focus.speak('end', START + 25 * MIN);
    expect(restart().line()).toBeNull();
  });

  it('turns check-ins off when their settings cannot be read, until the person changes one', () => {
    const db = openDatabase(':memory:');
    db.kv.set(CHECK_INS_KEY, '{"on":false,');
    const { focus } = setup({ db });
    expect(focus.settings()).toMatchObject({ on: false, unreadable: true });
    focus.setCheckIns({ perDay: 3 });
    expect(parseCheckIns(db.kv.get(CHECK_INS_KEY))).toMatchObject({ on: false, perDay: 3, unreadable: false });
  });

  it('reads a damaged count as today used up, and a damaged session as none', () => {
    const { focus, db, restart } = setup();
    focus.start(null, 'tray');
    db.kv.set(RUNTIME_KEY, '{nope');
    expect(restart().spoken(START).givenToday).toBeGreaterThanOrEqual(3);
    db.kv.set(FOCUS_KEY, '{"state":"on","startedAt":"x"}');
    expect(restart().state()).toEqual({ state: 'off' });
  });
});

describe('the e2e minute', () => {
  it('shortens a minute only for a whole number of milliseconds up to a real minute', () => {
    expect(parseMinuteMs('100')).toBe(100);
    expect(parseMinuteMs('60000')).toBe(60_000);
    for (const raw of [undefined, '', '0', '-5', '1.5', '60001', 'fast', 'Infinity']) expect(parseMinuteMs(raw)).toBe(60_000);
  });
});
