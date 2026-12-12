// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Reminder } from '../../../src/platform/contract';
import { openDatabase, type Database } from '../state/db';
import { CHECK_EVERY_MS, KEEP_FIRED_MS, SNOOZE_MS, type Fired } from './model';
import { createReminders, type Reminders } from './scheduler';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 11, 9, 0, 0);

let db: Database;
let fired: Fired[];
let lists: (readonly Reminder[])[];
let ids: number;

/** A fresh scheduler over the same table: what a restart of ORCA looks like. */
const boot = (fire: (f: Fired) => void = (f) => fired.push(f)): Reminders =>
  createReminders({ table: db.reminders, fire, changed: (list) => lists.push(list), newId: () => `r${++ids}` });

const at = (ms: number) => T0 + ms;
const add = (r: Reminders, text: string, dueAt: number) => {
  const result = r.add({ text, dueAt });
  if (!result.ok) throw new Error(result.error);
  return result.reminder;
};
const firedTexts = () => fired.map((f) => f.reminder.text);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  db = openDatabase(':memory:');
  fired = [];
  lists = [];
  ids = 0;
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});

describe('firing', () => {
  it('fires at its time and not before, once, on time', () => {
    const r = boot();
    r.start();
    add(r, 'Stretch', at(5 * MIN));
    vi.advanceTimersByTime(5 * MIN - 1);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(fired).toEqual([{ reminder: expect.objectContaining({ text: 'Stretch', state: 'fired', firedAt: at(5 * MIN) }), late: false }]);
    vi.advanceTimersByTime(60 * MIN);
    expect(fired).toHaveLength(1);
    expect(r.list()).toEqual([]);
    expect(lists.at(-1)).toEqual([]);
  });

  it('keeps one timer on the soonest reminder and re-arms it on every change', () => {
    const r = boot();
    r.start();
    add(r, 'later', at(10 * MIN));
    const soon = add(r, 'sooner', at(2 * MIN));
    expect(r.list().map((x) => x.text)).toEqual(['sooner', 'later']);
    vi.advanceTimersByTime(2 * MIN);
    expect(firedTexts()).toEqual(['sooner']);

    const gone = add(r, 'deleted before its time', at(5 * MIN));
    r.remove(gone.id);
    vi.advanceTimersByTime(8 * MIN);
    expect(firedTexts()).toEqual(['sooner', 'later']);
    expect(soon.id).toBe('r2');
  });

  it('a reminder for right now fires at once', () => {
    const r = boot();
    r.start();
    add(r, 'now', T0 - 30_000);
    vi.advanceTimersByTime(0);
    expect(fired).toEqual([{ reminder: expect.objectContaining({ text: 'now' }), late: false }]);
  });

  it('after a suspend, resume fires what came due, marked late', () => {
    const r = boot();
    r.start();
    add(r, 'during sleep', at(10 * MIN));
    // Suspend: the wall clock moves on, timers do not.
    vi.setSystemTime(at(3 * 60 * MIN));
    expect(fired).toEqual([]);
    r.check(); // powerMonitor 'resume' or 'unlock-screen'
    expect(fired).toEqual([{ reminder: expect.objectContaining({ text: 'during sleep' }), late: true }]);
    r.check();
    expect(fired).toHaveLength(1);
  });

  it('the periodic check catches a wall-clock jump that no event reports', () => {
    const r = boot();
    r.start();
    add(r, 'after the jump', at(30 * MIN));
    vi.setSystemTime(at(45 * MIN));
    vi.advanceTimersByTime(CHECK_EVERY_MS);
    expect(fired).toEqual([{ reminder: expect.objectContaining({ text: 'after the jump' }), late: true }]);
  });

  it('a reminder missed while ORCA was not running fires once at next start, late', () => {
    const first = boot();
    first.start();
    add(first, 'missed', at(5 * MIN));
    first.stop(); // quit before its time

    vi.setSystemTime(at(2 * 60 * MIN));
    boot().start();
    expect(fired).toEqual([{ reminder: expect.objectContaining({ text: 'missed', state: 'fired' }), late: true }]);

    boot().start(); // and a second restart does not fire it again
    expect(fired).toHaveLength(1);
  });

  it('a restart before its time still fires it on time', () => {
    const first = boot();
    first.start();
    add(first, 'survives a restart', at(5 * MIN));
    first.stop();
    vi.advanceTimersByTime(2 * MIN);
    boot().start();
    vi.advanceTimersByTime(3 * MIN);
    expect(fired).toEqual([{ reminder: expect.objectContaining({ text: 'survives a restart' }), late: false }]);
  });

  it('one reminder that cannot be shown does not stop the others, and is not retried', () => {
    const r = boot((f) => {
      fired.push(f);
      if (f.reminder.text === 'broken') throw new Error('no notification server');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    r.start();
    add(r, 'broken', at(MIN));
    add(r, 'fine', at(MIN));
    vi.advanceTimersByTime(MIN);
    expect(firedTexts().sort()).toEqual(['broken', 'fine']);
    vi.advanceTimersByTime(10 * MIN);
    expect(fired).toHaveLength(2);
  });
});

describe('two ORCA processes on one database', () => {
  it('fire a reminder once, even when both saw it pending', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-sched-'));
    const [one, two] = [openDatabase(path.join(dir, 'orca.db')), openDatabase(path.join(dir, 'orca.db'))];
    try {
      const shown: string[] = [];
      const first = createReminders({ table: one.reminders, fire: () => void shown.push('first'), changed: () => undefined });
      // The second reads the pending rows, and the first fires before the second stores anything: the race two processes run.
      let race: (() => void) | null = () => first.check();
      const second = createReminders({
        table: {
          ...two.reminders,
          pending: () => {
            const rows = two.reminders.pending();
            const run = race;
            race = null;
            run?.();
            return rows;
          },
        },
        fire: () => void shown.push('second'),
        changed: () => undefined,
      });
      expect(one.reminders.pending()).toEqual([]);
      first.add({ text: 'Once', dueAt: at(MIN) });
      vi.setSystemTime(at(MIN));
      second.check();
      expect(shown).toEqual(['first']);
      expect(two.reminders.pending()).toEqual([]);
      first.stop();
      second.stop();
    } finally {
      one.close();
      two.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('snooze, done and delete', () => {
  it('snooze brings a fired reminder back ten minutes from the press, and it fires again', () => {
    const r = boot();
    r.start();
    const { id } = add(r, 'tea', at(MIN));
    vi.advanceTimersByTime(MIN);
    vi.advanceTimersByTime(30_000);
    r.snooze(id);
    expect(r.list()).toEqual([{ id, text: 'tea', dueAt: at(MIN + 30_000 + SNOOZE_MS) }]);
    expect(lists.at(-1)).toEqual(r.list());
    vi.advanceTimersByTime(SNOOZE_MS);
    expect(firedTexts()).toEqual(['tea', 'tea']);
    expect(fired[1]?.late).toBe(false);
  });

  it('snooze and done do nothing to a reminder that has not fired, or after done', () => {
    const r = boot();
    r.start();
    const { id } = add(r, 'not yet', at(10 * MIN));
    r.snooze(id);
    r.done(id);
    expect(r.list()).toEqual([{ id, text: 'not yet', dueAt: at(10 * MIN) }]);
    vi.advanceTimersByTime(10 * MIN);
    r.done(id);
    expect(db.reminders.get(id)?.state).toBe('done');
    r.snooze(id);
    r.done(id);
    expect(db.reminders.get(id)?.state).toBe('done');
    expect(r.list()).toEqual([]);
    r.snooze('no-such-id');
  });

  it('delete removes a pending reminder but never a fired one', () => {
    const r = boot();
    r.start();
    const { id } = add(r, 'shown', at(MIN));
    vi.advanceTimersByTime(MIN);
    r.remove(id);
    expect(db.reminders.get(id)?.state).toBe('fired');
    r.remove(42);
    r.remove(undefined);
    expect(fired).toHaveLength(1);
  });

  it('start prunes fired rows older than the retention, and keeps newer ones', () => {
    const r = boot();
    r.start();
    const { id } = add(r, 'old news', at(MIN));
    vi.advanceTimersByTime(MIN);
    r.stop();
    vi.setSystemTime(at(MIN + KEEP_FIRED_MS - 1));
    boot().start();
    expect(db.reminders.get(id)).not.toBeNull();
    vi.setSystemTime(at(MIN + KEEP_FIRED_MS + 1));
    boot().start();
    expect(db.reminders.get(id)).toBeNull();
  });
});

describe('adding', () => {
  it('main refuses bad input whatever the page sent, and stores the cleaned text', () => {
    const r = boot();
    r.start();
    const refused = (raw: unknown) => {
      const result = r.add(raw);
      return result.ok ? 'stored' : result.error;
    };
    expect(refused(null)).toBe('empty');
    expect(refused({ text: '  \n\t ', dueAt: at(MIN) })).toBe('empty');
    expect(refused({ text: 'x'.repeat(201), dueAt: at(MIN) })).toBe('too-long');
    expect(refused({ text: 'ok', dueAt: '2026-12-11' })).toBe('bad-time');
    expect(refused({ text: 'ok', dueAt: at(MIN) + 0.5 })).toBe('bad-time');
    expect(refused({ text: 'ok', dueAt: T0 - 61_000 })).toBe('past');
    expect(refused({ text: 'ok', dueAt: at(367 * 24 * 60 * MIN) })).toBe('too-far');
    expect(r.list()).toEqual([]);

    const result = r.add({ text: '  Call\nmum \u0007 back  ', dueAt: at(MIN), extra: 'ignored' });
    expect(result).toEqual({ ok: true, reminder: { id: 'r1', text: 'Call mum back', dueAt: at(MIN) } });
    expect(db.reminders.get('r1')).toEqual({ id: 'r1', text: 'Call mum back', dueAt: at(MIN), createdAt: T0, firedAt: null, state: 'pending' });
    // 200 characters is the limit, counted as characters people see, not UTF-16 units.
    expect(refused({ text: '🌙'.repeat(200), dueAt: at(MIN) })).toBe('stored');
  });

  it('holds at most 100 pending reminders', () => {
    const r = boot();
    r.start();
    for (let i = 0; i < 100; i++) add(r, `n${i}`, at(MIN + i));
    expect(r.add({ text: 'one too many', dueAt: at(MIN) })).toEqual({ ok: false, error: 'too-many' });
  });
});
