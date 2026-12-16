import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_INS_KEY, type FocusLine } from '../../../src/focus/model';
import { openDatabase } from '../state/db';
import { createFocus } from './focus';
import { createFocusScheduler } from './scheduler';

const MIN = 60_000;
const START = new Date(2026, 11, 14, 9, 10).getTime();
/** No quiet hours, so these tests do not depend on the time of day they run in. */
const ANYTIME = { from: 0, to: 0 };

function setup() {
  const db = openDatabase(':memory:');
  const fired: FocusLine[] = [];
  const focus = createFocus({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), changed: () => scheduler.arm() });
  const scheduler = createFocusScheduler({ focus, fire: (line) => fired.push(line) });
  focus.setCheckIns(ANYTIME);
  scheduler.start();
  return { db, focus, scheduler, fired };
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the planned end', () => {
  it('shows her line at the end, once', () => {
    const { focus, fired } = setup();
    focus.start(25, 'tray');
    vi.advanceTimersByTime(25 * MIN - 1);
    expect(fired).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(fired).toMatchObject([{ kind: 'end' }]);
    vi.advanceTimersByTime(59 * MIN);
    expect(fired).toHaveLength(1);
  });

  it('shows it inside quiet hours, past the daily limit and while snoozed, because it is the timer you asked for', () => {
    const { focus, fired } = setup();
    focus.setCheckIns({ perDay: 1, from: 9 * 60, to: 18 * 60 });
    focus.snooze('tomorrow');
    focus.start(25, 'tray');
    vi.advanceTimersByTime(25 * MIN);
    expect(fired).toMatchObject([{ kind: 'end' }]);
  });

  it('never speaks for a session with no end until it runs long', () => {
    const { focus, fired } = setup();
    focus.start(null, 'tray');
    vi.advanceTimersByTime(89 * MIN);
    expect(fired).toHaveLength(0);
    vi.advanceTimersByTime(MIN);
    expect(fired).toMatchObject([{ kind: 'check-in' }]);
  });
});

describe('running long', () => {
  it('brings a check-in 60 minutes after the end, then one at least 60 minutes after each', () => {
    const { focus, fired } = setup();
    focus.setCheckIns({ perDay: 3 });
    focus.start(25, 'tray');
    vi.advanceTimersByTime(25 * MIN);
    focus.respond(fired[0]!.id, 'keep-going', 'companion');
    vi.advanceTimersByTime(60 * MIN);
    expect(fired.map((l) => l.kind)).toEqual(['end', 'check-in']);
    vi.advanceTimersByTime(59 * MIN);
    expect(fired).toHaveLength(2);
    vi.advanceTimersByTime(MIN);
    expect(fired.map((l) => l.kind)).toEqual(['end', 'check-in', 'check-in']);
  });

  it('holds check-ins until tomorrow morning after No more today, while a planned end still shows', () => {
    const { focus, fired } = setup();
    focus.start(null, 'tray');
    vi.advanceTimersByTime(90 * MIN);
    focus.respond(fired[0]!.id, 'no-more-today', 'companion');
    focus.start(25, 'tray');
    vi.advanceTimersByTime(25 * MIN);
    expect(fired.map((l) => l.kind)).toEqual(['check-in', 'end']);
    vi.advanceTimersByTime(new Date(2026, 11, 15, 8).getTime() - 1 - Date.now());
    expect(fired).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(fired.map((l) => l.kind)).toEqual(['check-in', 'end', 'check-in']);
  });

  it('holds it until tomorrow morning when that is what was asked', () => {
    const { focus, fired } = setup();
    focus.start(null, 'tray');
    focus.snooze('tomorrow');
    vi.advanceTimersByTime(22 * 60 * MIN);
    expect(fired).toHaveLength(0);
    vi.advanceTimersByTime(60 * MIN);
    expect(Date.now()).toBe(new Date(2026, 11, 15, 8, 10).getTime());
    expect(fired).toHaveLength(1);
  });

  it('stops at the daily limit and speaks again the next day', () => {
    const { focus, fired } = setup();
    focus.setCheckIns({ perDay: 1 });
    focus.start(null, 'tray');
    vi.advanceTimersByTime(90 * MIN);
    expect(fired).toHaveLength(1);
    vi.advanceTimersByTime(8 * 60 * MIN);
    expect(fired).toHaveLength(1);
    // Local midnight has passed: the count starts again, and a check-in is due at once.
    vi.advanceTimersByTime(24 * 60 * MIN);
    expect(fired).toHaveLength(2);
  });

  it('says nothing when the stored check-in settings cannot be read', () => {
    const db = openDatabase(':memory:');
    db.kv.set(CHECK_INS_KEY, '{');
    const fired: FocusLine[] = [];
    const focus = createFocus({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), changed: () => scheduler.arm() });
    const scheduler = createFocusScheduler({ focus, fire: (l) => fired.push(l) });
    scheduler.start();
    focus.start(null, 'tray');
    vi.advanceTimersByTime(24 * 60 * MIN);
    expect(fired).toHaveLength(0);
    scheduler.stop();
  });

  it('says nothing while check-ins are off, and resumes when they are turned on', () => {
    const { focus, fired } = setup();
    focus.setCheckIns({ on: false });
    focus.start(null, 'tray');
    vi.advanceTimersByTime(300 * MIN);
    expect(fired).toHaveLength(0);
    focus.setCheckIns({ on: true });
    vi.advanceTimersByTime(1);
    expect(fired).toHaveLength(1);
  });

  it('waits out quiet hours, then speaks once, never several', () => {
    const { focus, fired } = setup();
    const start = new Date(2026, 11, 14, 21).getTime();
    vi.setSystemTime(start);
    focus.setCheckIns({ from: 22 * 60, to: 8 * 60 });
    focus.start(null, 'tray');
    vi.advanceTimersByTime(10 * 60 * MIN);
    expect(Date.now()).toBe(new Date(2026, 11, 15, 7).getTime());
    expect(fired).toHaveLength(0);
    vi.advanceTimersByTime(60 * MIN);
    expect(fired).toHaveLength(1);
    vi.advanceTimersByTime(30 * MIN);
    expect(fired).toHaveLength(1);
  });
});

describe('a check-in that is overdue when quiet hours hold (22:00 to 08:00)', () => {
  const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
  const until = (time: number) => vi.advanceTimersByTime(time - Date.now());
  const quiet = (from: number) => {
    vi.setSystemTime(from);
    const s = setup();
    s.focus.setCheckIns({ from: 22 * 60, to: 8 * 60 });
    return s;
  };
  const heldUntilMorning = (fired: readonly FocusLine[]) => {
    const before = fired.length;
    until(local(15, 8) - 1);
    expect(fired).toHaveLength(before);
    vi.advanceTimersByTime(1);
    expect(fired.map((l) => l.kind)).toEqual([...fired.slice(0, before).map((l) => l.kind), 'check-in']);
  };

  it('waits for 08:00 when the computer wakes at 07:00 after the end line', () => {
    const { focus, scheduler, fired } = quiet(local(14, 20));
    focus.start(50, 'tray');
    until(local(14, 21));
    expect(fired.map((l) => l.kind)).toEqual(['end']);
    // Asleep from 21:00: no timer runs, and the wall clock moves on.
    vi.setSystemTime(local(15, 7));
    scheduler.check();
    expect(fired).toHaveLength(1);
    heldUntilMorning(fired);
  });

  it('waits for 08:00 when a snooze is resumed at 23:00', () => {
    const { focus, fired } = quiet(local(14, 19));
    focus.start(null, 'tray');
    until(local(14, 20));
    focus.snooze('tomorrow');
    until(local(14, 23));
    focus.snooze('resume');
    vi.advanceTimersByTime(1);
    expect(fired).toHaveLength(0);
    heldUntilMorning(fired);
  });

  it('waits for 08:00 when the daily limit is raised at 23:00', () => {
    const { focus, fired } = quiet(local(14, 12));
    focus.start(null, 'tray');
    until(local(14, 23));
    expect(fired).toHaveLength(2);
    focus.setCheckIns({ perDay: 3 });
    vi.advanceTimersByTime(1);
    expect(fired).toHaveLength(2);
    heldUntilMorning(fired);
  });

  it('waits for 08:00 when check-ins are turned on at 23:30', () => {
    const { focus, fired } = quiet(local(14, 19));
    focus.setCheckIns({ on: false });
    focus.start(null, 'tray');
    until(local(14, 23, 30));
    focus.setCheckIns({ on: true });
    vi.advanceTimersByTime(1);
    expect(fired).toHaveLength(0);
    heldUntilMorning(fired);
  });

  it('waits for 08:00 when ORCA starts at 23:30 with a session that ran long while it was closed', () => {
    const { db, focus, scheduler } = quiet(local(14, 20));
    focus.start(null, 'tray');
    until(local(14, 21));
    scheduler.stop();
    vi.setSystemTime(local(14, 23, 30));
    const again = createFocus({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), changed: () => relaunched.arm() });
    const fired: FocusLine[] = [];
    const relaunched = createFocusScheduler({ focus: again, fire: (l) => fired.push(l) });
    relaunched.start();
    expect(fired).toHaveLength(0);
    heldUntilMorning(fired);
    relaunched.stop();
  });

  it('still comes at once when it is overdue outside quiet hours', () => {
    const { focus, scheduler, fired } = quiet(local(14, 20));
    focus.start(50, 'tray');
    until(local(14, 21));
    vi.setSystemTime(local(15, 9));
    scheduler.check();
    expect(fired.map((l) => l.kind)).toEqual(['end', 'check-in']);
  });
});

describe('time that jumps', () => {
  it('fires once when the clock leaps past the planned end and the check-in time, and not again on the next check', () => {
    const { focus, scheduler, fired } = setup();
    focus.start(25, 'tray');
    vi.setSystemTime(START + 5 * 60 * MIN);
    scheduler.check();
    scheduler.check();
    expect(fired.map((l) => l.kind)).toEqual(['end']);
    vi.advanceTimersByTime(MIN);
    expect(fired).toHaveLength(1);
  });

  it('is caught by the periodic check when the timer slept', () => {
    const { focus, fired } = setup();
    focus.start(25, 'tray');
    // A suspend: the wall clock moves, the timers do not run.
    vi.setSystemTime(START + 30 * MIN);
    vi.advanceTimersByTime(MIN);
    expect(fired).toMatchObject([{ kind: 'end' }]);
  });
});

describe('a restart', () => {
  it('shows a planned end that came while ORCA was not running, and does not repeat one already shown', () => {
    const { db, focus, fired } = setup();
    focus.start(25, 'tray');
    vi.advanceTimersByTime(25 * MIN);
    expect(fired).toHaveLength(1);
    const again = createFocus({ kv: db.kv, publish: (k, v) => db.kv.set(k, v) });
    const second: FocusLine[] = [];
    createFocusScheduler({ focus: again, fire: (l) => second.push(l) }).start();
    expect(second.map((l) => l.kind)).toEqual([]);
  });

  it('speaks late for an end that came while it was off', () => {
    const { db, focus } = setup();
    focus.start(25, 'tray');
    vi.setSystemTime(START + 40 * MIN);
    const again = createFocus({ kv: db.kv, publish: (k, v) => db.kv.set(k, v) });
    const second: FocusLine[] = [];
    createFocusScheduler({ focus: again, fire: (l) => second.push(l) }).start();
    expect(second).toMatchObject([{ kind: 'end' }]);
  });
});

describe('the length of a minute', () => {
  it('shortens every wait together, and nothing else', () => {
    const db = openDatabase(':memory:');
    const fired: FocusLine[] = [];
    const focus = createFocus({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), minuteMs: 10, changed: () => scheduler.arm() });
    const scheduler = createFocusScheduler({ focus, fire: (l) => fired.push(l) });
    focus.setCheckIns(ANYTIME);
    scheduler.start();
    focus.start(25, 'tray');
    vi.advanceTimersByTime(250);
    expect(fired.map((l) => l.kind)).toEqual(['end']);
    vi.advanceTimersByTime(600);
    expect(fired.map((l) => l.kind)).toEqual(['end', 'check-in']);
  });
});
