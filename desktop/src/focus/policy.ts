import { type CheckInSettings, type FocusState } from '../../../src/focus/model';

/** How long she waits before speaking up about a session that runs long, in milliseconds. */
export interface Timing {
  /** After a session's planned end. */
  readonly afterEnd: number;
  /** Into a session that has no end. */
  readonly noEnd: number;
  /** Between two things she says about one session. */
  readonly gap: number;
}

export const timing = (minuteMs: number): Timing => ({ afterEnd: 60 * minuteMs, noEnd: 90 * minuteMs, gap: 60 * minuteMs });

/** What main remembers about the running session and today, so a restart changes neither. */
export interface Spoken {
  /** Check-ins she gave on the local day of `now`. The planned-end line is the timer you asked for and does not count. */
  readonly givenToday: number;
  /** The last time she spoke about this session, the end line or a check-in. */
  readonly lastSpokeAt: number | null;
  readonly endAnnounced: boolean;
}

export type Action = { readonly at: number; readonly kind: 'end' | 'check-in' };

const localMidnight = (ms: number, daysAhead: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysAhead).getTime();
};

const localClock = (ms: number, daysAhead: number, minutes: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysAhead, 0, minutes).getTime();
};

const minuteOfDay = (ms: number): number => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

const inQuietHours = ({ from, to }: Pick<CheckInSettings, 'from' | 'to'>, minute: number): boolean => {
  if (from === to) return false;
  return from < to ? minute >= from && minute < to : minute >= from || minute < to;
};

/** The first moment at or after `at` that is outside quiet hours. Local clock arithmetic, so a 23 or 25 hour day needs no special case. */
function afterQuietHours(settings: Pick<CheckInSettings, 'from' | 'to'>, at: number): number {
  let t = at;
  // A shift lands on `to`, which is outside the hours; the loop only guards against a clock that skips that minute.
  for (let guard = 0; guard < 3 && inQuietHours(settings, minuteOfDay(t)); guard++) {
    const wraps = settings.from > settings.to;
    const sameDay = !wraps || minuteOfDay(t) < settings.to;
    t = localClock(t, sameDay ? 0 : 1, settings.to);
  }
  return t;
}

/** The planned end, until her line for it has been shown. Quiet hours, snooze and the daily limit do not apply to it. */
export function nextEndLine(focus: FocusState, spoken: Pick<Spoken, 'endAnnounced'>): number | null {
  return focus.state === 'on' && focus.endsAt !== null && !spoken.endAnnounced ? focus.endsAt : null;
}

/**
 * The next time she may check in about a session that runs long, or null. A check-in comes 60 minutes after the
 * planned end, or 90 minutes into a session with no end, and later ones 60 minutes after she last spoke. It waits
 * for the daily limit to reset, for a snooze to end and for quiet hours to end, and so never piles up.
 */
export function nextCheckIn(focus: FocusState, settings: CheckInSettings, spoken: Spoken, now: number, t: Timing): number | null {
  if (focus.state !== 'on' || !settings.on) return null;
  const natural = spoken.lastSpokeAt !== null ? spoken.lastSpokeAt + t.gap : focus.endsAt !== null ? focus.endsAt + t.afterEnd : focus.startedAt + t.noEnd;
  let at = natural;
  if (spoken.givenToday >= settings.perDay) at = Math.max(at, localMidnight(now, 1));
  if (settings.snoozedUntil !== null) at = Math.max(at, settings.snoozedUntil);
  const showsAt = Math.max(at, now);
  return afterQuietHours(settings, showsAt);
}

/** What she does next, and when. The end line wins a tie, because a check-in always follows it by at least `gap`. */
export function nextAction(focus: FocusState, settings: CheckInSettings, spoken: Spoken, now: number, t: Timing): Action | null {
  const end = nextEndLine(focus, spoken);
  const checkIn = nextCheckIn(focus, settings, spoken, now, t);
  if (end !== null && (checkIn === null || end <= checkIn)) return { at: end, kind: 'end' };
  return checkIn === null ? null : { at: checkIn, kind: 'check-in' };
}

