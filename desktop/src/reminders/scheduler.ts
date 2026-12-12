import { randomUUID } from 'node:crypto';
import type { AddReminderResult, Reminder } from '../../../src/platform/contract';
import type { ReminderTable } from '../state/db';
import { CHECK_EVERY_MS, KEEP_FIRED_MS, isLate, nextDelay, parseNewReminder, toReminder, transition, type Fired, type ReminderAction, type ReminderRow } from './model';

export interface SchedulerDeps {
  readonly table: ReminderTable;
  /** Shows a reminder whose time came: the notification, the inbox entry, her line. */
  readonly fire: (fired: Fired) => void;
  /** The pending list after a change (added, deleted, fired, snoozed). */
  readonly changed: (pending: readonly Reminder[]) => void;
  readonly clock?: () => number;
  readonly newId?: () => string;
}

export interface Reminders {
  /** Pending reminders, soonest first. */
  list(): Reminder[];
  add(raw: unknown): AddReminderResult;
  /** Deletes a pending reminder. A fired one belongs to its notification and stays. */
  remove(raw: unknown): void;
  snooze(id: string): void;
  done(id: string): void;
  /** Fires everything due, then re-arms. The timer, the periodic check, resume and unlock all call this. */
  check(): void;
  /** Prunes old rows, fires what came due while ORCA was not running (late), and starts the periodic check. */
  start(): void;
  stop(): void;
}

/**
 * The reminder scheduler. Electron-free: main gives it the SQLite table and the
 * side effects, tests give it fake timers. One timer points at the soonest pending
 * reminder and is re-armed after every change; a coarse periodic check catches
 * what that timer cannot see (wall-clock jumps, a suspend without a resume event).
 */
export function createReminders({ table, fire, changed, clock = Date.now, newId = randomUUID }: SchedulerDeps): Reminders {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let periodic: ReturnType<typeof setInterval> | undefined;

  const list = (): Reminder[] => table.pending().map(toReminder);
  const announce = () => changed(list());

  const arm = () => {
    clearTimeout(timer);
    const delay = nextDelay(table.pending(), clock());
    timer = delay === null ? undefined : setTimeout(check, delay);
  };

  function check(): void {
    const now = clock();
    const due = table.pending().filter((row) => row.dueAt <= now);
    for (const row of due) {
      const fired = transition(row, { type: 'fire', at: now });
      // Stored as fired before anything is shown, so it fires once even if showing it fails, and only while it is
      // still pending: another ORCA process on the same file may have fired it between our read and this write.
      if (!fired || !table.update(fired, row.state)) continue;
      try {
        fire({ reminder: fired, late: isLate(row, now) });
      } catch (error) {
        console.error('[orca] a reminder could not be shown', error);
      }
    }
    if (due.length > 0) announce();
    arm();
  }

  const act = (id: string, action: ReminderAction) => {
    const row = table.get(id);
    const next = row && transition(row, action);
    if (!next || !table.update(next, row.state)) return;
    announce();
    arm();
  };

  return {
    list,
    add(raw) {
      const now = clock();
      const parsed = parseNewReminder(raw, now, table.pending().length);
      if (!parsed.ok) return parsed;
      const row: ReminderRow = { id: newId(), ...parsed.value, createdAt: now, firedAt: null, state: 'pending' };
      table.put(row);
      announce();
      arm();
      return { ok: true, reminder: toReminder(row) };
    },
    remove(raw) {
      if (typeof raw !== 'string' || table.get(raw)?.state !== 'pending') return;
      table.remove(raw);
      announce();
      arm();
    },
    snooze: (id) => act(id, { type: 'snooze', at: clock() }),
    done: (id) => act(id, { type: 'done' }),
    check,
    start() {
      table.prune(clock() - KEEP_FIRED_MS);
      check();
      clearInterval(periodic);
      periodic = setInterval(check, CHECK_EVERY_MS);
    },
    stop() {
      clearTimeout(timer);
      clearInterval(periodic);
    },
  };
}
