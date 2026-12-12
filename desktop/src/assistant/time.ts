const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, '0');

/**
 * An instant as an RFC 3339 date-time in the machine's local time with its UTC offset, such as
 * 2026-12-11T15:30:00+01:00. The model reads and writes times in this form: it sees the offset,
 * and `Date.parse` turns its answer back into the same instant.
 */
export function localIso(ms: number): string {
  const d = new Date(ms);
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  );
}

/** RFC 3339 with an explicit offset or Z. A date-time without one would mean "some local time", which the model must not leave open. */
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/i;

/** Epoch milliseconds for an RFC 3339 date-time, or null when it is not one. */
export function parseInstant(text: string): number | null {
  if (!RFC3339.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/** The IANA time zone main runs in, such as Europe/Berlin. */
export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const spokenDay = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const spokenClock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Friday, 11 December 2026, 14:03", for the context note. English, like the persona. */
export const spokenTime = (ms: number): string => `${spokenDay.format(ms)}, ${spokenClock.format(ms)}`;

const chip = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** A short local time for the chat's action lines, in the machine's own locale. */
export const shortTime = (ms: number): string => chip.format(ms);
