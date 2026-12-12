import { REMINDER_TEXT_MAX, type NewReminder, type Reminder, type ReminderError } from '../../../src/platform/contract';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** What the user can write and schedule. Main enforces these; the page only mirrors them. */
export const REMINDER_LIMITS = {
  text: REMINDER_TEXT_MAX,
  pending: 100,
  /** Further ahead than this is almost certainly a typo in the year. */
  aheadMs: 366 * DAY,
  /** A time this far in the past still counts as "now" (the form took a moment to submit). */
  pastSlackMs: MINUTE,
} as const;

export const SNOOZE_MS = 10 * MINUTE;
/** Fired more than this after its time (suspend, a clock change, or ORCA not running), a reminder says so. */
export const LATE_AFTER_MS = MINUTE;
/** The coarse re-check that catches what a timer cannot: wall-clock jumps and suspend without a resume event. */
export const CHECK_EVERY_MS = MINUTE;
/** Fired and done rows are kept this long, then pruned at start. The inbox keeps its own copy. */
export const KEEP_FIRED_MS = 30 * DAY;
/** setTimeout fires at once for any delay above 2^31 - 1 ms (about 24.8 days). */
export const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * pending: waiting for its time (a snoozed reminder is pending again, with `firedAt` set).
 * fired: shown, waiting for Snooze or Done, or for nothing.
 * done: the user pressed Done.
 */
export type ReminderState = 'pending' | 'fired' | 'done';

export interface ReminderRow {
  readonly id: string;
  readonly text: string;
  readonly dueAt: number;
  readonly createdAt: number;
  /** When it last fired. Null until then; kept through a snooze. */
  readonly firedAt: number | null;
  readonly state: ReminderState;
}

export type ReminderAction = { readonly type: 'fire'; readonly at: number } | { readonly type: 'snooze'; readonly at: number } | { readonly type: 'done' };

/** Each state lists the actions it accepts. Anything else is ignored, so a doubled click or a stale button does nothing. */
const TRANSITIONS: { readonly [S in ReminderState]: { readonly [A in ReminderAction['type']]?: (row: ReminderRow, action: Extract<ReminderAction, { type: A }>) => ReminderRow } } = {
  pending: { fire: (row, { at }) => ({ ...row, state: 'fired', firedAt: at }) },
  fired: {
    snooze: (row, { at }) => ({ ...row, state: 'pending', dueAt: at + SNOOZE_MS }),
    done: (row) => ({ ...row, state: 'done' }),
  },
  done: {},
};

/** The row after `action`, or null when its state does not accept it. */
export function transition(row: ReminderRow, action: ReminderAction): ReminderRow | null {
  const step = TRANSITIONS[row.state][action.type] as ((row: ReminderRow, action: ReminderAction) => ReminderRow) | undefined;
  return step ? step(row, action) : null;
}

export const isLate = (row: ReminderRow, firedAt: number): boolean => firedAt - row.dueAt > LATE_AFTER_MS;

/** Milliseconds until the earliest pending reminder, clamped to what setTimeout can hold, or null with none pending. */
export function nextDelay(pending: readonly ReminderRow[], now: number): number | null {
  if (pending.length === 0) return null;
  const earliest = Math.min(...pending.map((r) => r.dueAt));
  return Math.min(Math.max(earliest - now, 0), MAX_TIMER_MS);
}

export const toReminder = ({ id, text, dueAt }: ReminderRow): Reminder => ({ id, text, dueAt });

/** Bidi overrides and isolates (U+202A to U+202E, U+2066 to U+2069) can make the text read differently from what it is. */
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/gu;

/**
 * One line for a notification: control characters, line breaks and runs of spaces become one space, and bidi
 * controls go. Other format characters stay: they hold emoji together (the joiner in 👩‍💻, the tags in a flag).
 */
const normalize = (text: string): string => text.replace(BIDI_CONTROLS, '').replace(/[\p{Cc}\s]+/gu, ' ').trim();

export type Parsed<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** A page's request to add a reminder. Pages are outside main's trust boundary, so everything is checked here. */
export function parseNewReminder(raw: unknown, now: number, pendingCount: number): Parsed<NewReminder, ReminderError> {
  const { text, dueAt } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (typeof text !== 'string') return { ok: false, error: 'empty' };
  const clean = normalize(text);
  if (clean === '') return { ok: false, error: 'empty' };
  if ([...clean].length > REMINDER_LIMITS.text) return { ok: false, error: 'too-long' };
  if (typeof dueAt !== 'number' || !Number.isSafeInteger(dueAt)) return { ok: false, error: 'bad-time' };
  if (dueAt < now - REMINDER_LIMITS.pastSlackMs) return { ok: false, error: 'past' };
  if (dueAt > now + REMINDER_LIMITS.aheadMs) return { ok: false, error: 'too-far' };
  if (pendingCount >= REMINDER_LIMITS.pending) return { ok: false, error: 'too-many' };
  return { ok: true, value: { text: clean, dueAt } };
}

/** A reminder whose time came, and whether it came late (ORCA was not running, the machine slept, the clock jumped). */
export interface Fired {
  readonly reminder: ReminderRow;
  readonly late: boolean;
}

/** The notification and inbox title. A late one says so, and when it was due. */
export const reminderTitle = ({ reminder, late }: Fired, formatDue: (dueAt: number) => string): string =>
  late ? `Late reminder, due ${formatDue(reminder.dueAt)}` : 'Reminder';
