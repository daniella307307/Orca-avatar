export const FOCUS_KEY = 'orca.focus';
export const CHECK_INS_KEY = 'orca.check-ins';
export const FOCUS_LINE_KEY = 'orca.focus-line';

const MINUTE = 60_000;

/** The shortest and longest session a person or her tool can start. */
export const FOCUS_MINUTES = { min: 5, max: 180 } as const;
/** What the tray and the chip offer. `null` is "until I stop". */
export const FOCUS_CHOICES: readonly (number | null)[] = [25, 50, 90, null];

export const focusChoiceLabel = (minutes: number | null): string => (minutes === null ? 'Until I stop' : `${minutes} minutes`);

export type FocusState =
  | { readonly state: 'off' }
  /** `endsAt` is a time, or null for "until I stop". Being over time is derived from it and the clock, never stored. */
  | { readonly state: 'on'; readonly startedAt: number; readonly endsAt: number | null };
export type FocusOn = Extract<FocusState, { state: 'on' }>;

export const FOCUS_OFF: FocusState = { state: 'off' };

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseJson(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

/** A value that cannot be read is no session: damage must never leave a timer running that nobody started. */
export function parseFocus(raw: string | null): FocusState {
  const r = asRecord(parseJson(raw));
  if (r['state'] !== 'on' || !finite(r['startedAt'])) return FOCUS_OFF;
  const { startedAt, endsAt } = r;
  if (endsAt === null) return { state: 'on', startedAt, endsAt: null };
  if (!finite(endsAt) || endsAt <= startedAt || endsAt - startedAt > FOCUS_MINUTES.max * MINUTE) return FOCUS_OFF;
  return { state: 'on', startedAt, endsAt };
}

export const serializeFocus = (focus: FocusState): string => JSON.stringify(focus);

/** A page's or her tool's request to start: whole minutes in range, or null for no end. Anything else is not a request. */
export function parseFocusInput(raw: unknown): { readonly minutes: number | null } | null {
  if (raw === null) return { minutes: null };
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= FOCUS_MINUTES.min && raw <= FOCUS_MINUTES.max ? { minutes: raw } : null;
}

export const isOver = (focus: FocusOn, now: number): boolean => focus.endsAt !== null && now >= focus.endsAt;

/** "18 min left", "12 min over" or "Until you stop". */
export function focusLabel(focus: FocusOn, now: number): string {
  if (focus.endsAt === null) return 'Until you stop';
  if (now < focus.endsAt) return `${Math.ceil((focus.endsAt - now) / MINUTE)} min left`;
  const over = Math.floor((now - focus.endsAt) / MINUTE);
  return over < 1 ? 'Time is up' : `${over} min over`;
}

export const QUIET_STEP = 30;
export const MINUTES_PER_DAY = 24 * 60;
export const PER_DAY_CHOICES = [1, 2, 3] as const;
export type PerDay = (typeof PER_DAY_CHOICES)[number];

export interface CheckInSettings {
  readonly on: boolean;
  readonly perDay: PerDay;
  /** Quiet hours, as minutes after local midnight. They may wrap midnight, and equal ends mean none. */
  readonly from: number;
  readonly to: number;
  readonly snoozedUntil: number | null;
  /** ORCA could not read what was stored and turned check-ins off. Kept until the person changes a setting, so the page can say so. */
  readonly unreadable: boolean;
}

/** On by default (plan decision 6), at most two a day, quiet from 22:00 to 08:00. */
export const DEFAULT_CHECK_INS: CheckInSettings = { on: true, perDay: 2, from: 22 * 60, to: 8 * 60, snoozedUntil: null, unreadable: false };

export const isPerDay = (v: unknown): v is PerDay => PER_DAY_CHOICES.includes(v as PerDay);
export const isQuietMinute = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MINUTES_PER_DAY && v % QUIET_STEP === 0;

/** A value with any part that cannot be read turns check-ins off: damage must never make her speak more often. What can be read is kept. */
export function parseCheckIns(raw: string | null): CheckInSettings {
  if (raw === null) return DEFAULT_CHECK_INS;
  const r = asRecord(parseJson(raw));
  let damaged = false;
  const read = <T>(key: keyof CheckInSettings, valid: (v: unknown) => v is T, fallback: T): T => {
    if (valid(r[key])) return r[key];
    damaged = true;
    return fallback;
  };
  const d = DEFAULT_CHECK_INS;
  const on = read('on', (v): v is boolean => typeof v === 'boolean', d.on);
  const perDay = read('perDay', isPerDay, d.perDay);
  const from = read('from', isQuietMinute, d.from);
  const to = read('to', isQuietMinute, d.to);
  const snoozedUntil = read('snoozedUntil', (v): v is number | null => v === null || finite(v), d.snoozedUntil);
  return { on: on && !damaged, perDay, from, to, snoozedUntil, unreadable: damaged || r['unreadable'] === true };
}

export const serializeCheckIns = (settings: CheckInSettings): string => JSON.stringify(settings);

export type CheckInPatch = Partial<Pick<CheckInSettings, 'on' | 'perDay' | 'from' | 'to'>>;

/** What a page may change. Each field is taken only when it is one of the offered values; the snooze has its own choices. */
export function parseCheckInPatch(raw: unknown): CheckInPatch {
  const r = asRecord(raw);
  return {
    ...(typeof r['on'] === 'boolean' ? { on: r['on'] } : {}),
    ...(isPerDay(r['perDay']) ? { perDay: r['perDay'] } : {}),
    ...(isQuietMinute(r['from']) ? { from: r['from'] } : {}),
    ...(isQuietMinute(r['to']) ? { to: r['to'] } : {}),
  };
}

export const SNOOZE_CHOICES = ['hour', 'tomorrow', 'resume'] as const;
export type SnoozeChoice = (typeof SNOOZE_CHOICES)[number];
export const isSnoozeChoice = (v: unknown): v is SnoozeChoice => SNOOZE_CHOICES.includes(v as SnoozeChoice);

/** The three buttons of a line. No more today snoozes check-ins until tomorrow morning. */
export const LINE_ACTIONS = ['keep-going', 'take-a-break', 'no-more-today'] as const;
export type LineAction = (typeof LINE_ACTIONS)[number];
export const isLineAction = (v: unknown): v is LineAction => LINE_ACTIONS.includes(v as LineAction);

/** Her line while it waits for an answer. `session` is the `startedAt` of the session it is about; it goes with that session. */
export interface FocusLine {
  readonly id: number;
  readonly kind: 'end' | 'check-in';
  readonly text: string;
  readonly session: number;
}

export function parseFocusLine(raw: string | null): FocusLine | null {
  const r = asRecord(parseJson(raw));
  const { id, kind, text, session } = r;
  return finite(id) && (kind === 'end' || kind === 'check-in') && typeof text === 'string' && finite(session) ? { id, kind, text, session } : null;
}

/** Which of its buttons a line offers. Both offer a break and more time; only a check-in offers quiet. */
export const lineActions = (kind: FocusLine['kind']): readonly LineAction[] => (kind === 'end' ? ['keep-going', 'take-a-break'] : ['take-a-break', 'keep-going', 'no-more-today']);

export const LINE_ACTION_LABELS: Readonly<Record<LineAction, string>> = { 'keep-going': 'Keep going', 'take-a-break': 'Take a break', 'no-more-today': 'No more today' };

export const clockLabel = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** What the per-turn note says about a running session. Minutes are whole; `left` is negative once over. */
export interface FocusNote {
  readonly startedAt: number;
  readonly minutes: number | null;
  readonly left: number | null;
}
