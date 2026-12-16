import type { ContextSource } from '../../../src/context/model';
import { tomorrowMorning } from '../../../src/context/privacy';
import {
  CHECK_INS_KEY,
  FOCUS_KEY,
  FOCUS_LINE_KEY,
  FOCUS_OFF,
  lineActions,
  PER_DAY_CHOICES,
  parseCheckIns,
  parseFocus,
  parseJson,
  serializeCheckIns,
  serializeFocus,
  type CheckInPatch,
  type CheckInSettings,
  type FocusLine,
  type FocusNote,
  type FocusState,
  type LineAction,
  type SnoozeChoice,
} from '../../../src/focus/model';
import type { Kv } from '../state/db';
import type { Spoken } from './policy';

/** Where the person's count of today and the running session's last word are kept. Main-only: no page reads it. */
export const RUNTIME_KEY = 'shell.focus.runtime';

interface Runtime {
  /** The local calendar day the count belongs to, as year-month-day. */
  readonly day: string | null;
  readonly count: number;
  /** The `startedAt` of the session `lastSpokeAt` and `endAnnounced` belong to. */
  readonly session: number | null;
  readonly lastSpokeAt: number | null;
  readonly endAnnounced: boolean;
}

const localDay = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const FRESH: Runtime = { day: null, count: 0, session: null, lastSpokeAt: null, endAnnounced: false };

/** A value that cannot be read counts today as used up: damage must never let her speak more often. */
function parseRuntime(raw: string | null, now: number): Runtime {
  if (raw === null) return FRESH;
  const r = parseJson(raw);
  const o = typeof r === 'object' && r !== null && !Array.isArray(r) ? (r as Record<string, unknown>) : null;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  if (o === null || (o['day'] !== null && typeof o['day'] !== 'string') || !Number.isInteger(o['count']) || (o['count'] as number) < 0) return { ...FRESH, day: localDay(now), count: Math.max(...PER_DAY_CHOICES) };
  return { day: o['day'] as string | null, count: o['count'] as number, session: num(o['session']), lastSpokeAt: num(o['lastSpokeAt']), endAnnounced: o['endAnnounced'] === true };
}

export interface FocusDeps {
  readonly kv: Kv;
  readonly publish: (key: string, value: string) => void;
  /** One short line from her, shown in every window for a few seconds. */
  readonly say?: (text: string) => void;
  /** Something a window or the tray shows changed. */
  readonly changed?: () => void;
  /** A start or end joins the context log. Main passes the context's own, which skips it while context is paused. */
  readonly record?: (value: 'start' | 'end', source: ContextSource) => void;
  readonly clock?: () => number;
  /** How long a minute lasts. 60 000 except in the e2e, which cannot wait an hour. */
  readonly minuteMs?: number;
}

export interface Focus {
  state(): FocusState;
  settings(): CheckInSettings;
  line(): FocusLine | null;
  /** What the policy needs to know about today and the running session. */
  spoken(now: number): Spoken;
  start(minutes: number | null, source: ContextSource): void;
  end(source: ContextSource): void;
  setCheckIns(patch: CheckInPatch): void;
  snooze(choice: SnoozeChoice): void;
  /** A button on her line. A line that was answered, or replaced, or whose session ended, takes no answer, and a line takes only its own buttons. */
  respond(lineId: number, action: LineAction, source: ContextSource): void;
  /** She is about to say something: records it for the limit and the gap, and puts her line up for answering. */
  speak(kind: FocusLine['kind'], now: number): FocusLine;
  note(): FocusNote | null;
  /** Exposed so the scheduler's waits scale with the same minute as the session's length. */
  minuteMs: number;
}

export const MINUTE_MS = 60_000;

/**
 * `ORCA_E2E_FOCUS_MINUTE_MS`: how long a minute lasts in focus and check-in timing, so the e2e need not wait an hour.
 * Only a whole number of milliseconds from 1 to a real minute counts; anything else leaves a minute a minute.
 */
export function parseMinuteMs(raw: string | undefined): number {
  const ms = Number(raw);
  return raw !== undefined && Number.isInteger(ms) && ms >= 1 && ms <= MINUTE_MS ? ms : MINUTE_MS;
}

export const END_LINE = 'Your time is up. Want to keep going, or take a break?';

/** A small fixed set, in her voice, each an offer. They never mention how the session went. */
export const CHECK_IN_LINES: readonly string[] = [
  'You have been at it a while. A stretch might feel nice.',
  'Just checking in. Water, maybe, or a little breather?',
  'Still going? I am here whenever you want a break ✦',
  'No pressure, but a short pause could be lovely.',
];

export const focusStartSaid = (minutes: number | null): string => (minutes === null ? 'Focus until you stop, I’m here ✦' : `Focus for ${minutes} minutes, I’ll keep time ✦`);
export const FOCUS_ENDED_SAID = 'Okay, focus is done ✦';

export function createFocus({ kv, publish, say = () => undefined, changed = () => undefined, record = () => undefined, clock = Date.now, minuteMs = MINUTE_MS }: FocusDeps): Focus {
  let focus = parseFocus(kv.get(FOCUS_KEY));
  let settings = parseCheckIns(kv.get(CHECK_INS_KEY));
  let runtime = parseRuntime(kv.get(RUNTIME_KEY), clock());
  let line: FocusLine | null = null;
  let lineId = 0;

  const saveRuntime = (next: Runtime) => {
    runtime = next;
    kv.set(RUNTIME_KEY, JSON.stringify(runtime));
  };
  const saveFocus = (next: FocusState) => {
    focus = next;
    publish(FOCUS_KEY, serializeFocus(focus));
  };
  const saveSettings = (next: CheckInSettings) => {
    settings = next;
    publish(CHECK_INS_KEY, serializeCheckIns(settings));
  };
  const setLine = (next: FocusLine | null) => {
    if (next === null && line === null) return;
    line = next;
    publish(FOCUS_LINE_KEY, JSON.stringify(line));
  };

  // A line is a question for the moment it is asked, so a restart does not bring it back.
  publish(FOCUS_LINE_KEY, 'null');
  if (focus.state === 'off' && runtime.session !== null) saveRuntime({ ...runtime, session: null, lastSpokeAt: null, endAnnounced: false });
  if (focus.state === 'on' && runtime.session !== focus.startedAt) saveRuntime({ ...runtime, session: focus.startedAt, lastSpokeAt: null, endAnnounced: false });

  const given = (now: number) => (runtime.day === localDay(now) ? runtime.count : 0);

  const end = (source: ContextSource) => {
    if (focus.state === 'off') return;
    saveFocus(FOCUS_OFF);
    setLine(null);
    saveRuntime({ ...runtime, session: null, lastSpokeAt: null, endAnnounced: false });
    record('end', source);
    say(FOCUS_ENDED_SAID);
    changed();
  };

  const choose = (next: CheckInSettings) => {
    if (serializeCheckIns({ ...next, unreadable: false }) === serializeCheckIns(settings)) return;
    saveSettings({ ...next, unreadable: false });
    changed();
  };

  const snooze = (choice: SnoozeChoice) => {
    const now = clock();
    choose({ ...settings, snoozedUntil: choice === 'hour' ? now + 60 * minuteMs : choice === 'tomorrow' ? tomorrowMorning(now) : null });
  };

  return {
    minuteMs,
    state: () => focus,
    settings: () => settings,
    line: () => line,
    spoken: (now) => ({ givenToday: given(now), lastSpokeAt: runtime.lastSpokeAt, endAnnounced: runtime.endAnnounced }),
    start(minutes, source) {
      const now = clock();
      saveFocus({ state: 'on', startedAt: now, endsAt: minutes === null ? null : now + minutes * minuteMs });
      setLine(null);
      saveRuntime({ ...runtime, session: now, lastSpokeAt: null, endAnnounced: false });
      record('start', source);
      say(focusStartSaid(minutes));
      changed();
    },
    end,
    setCheckIns: (patch) => choose({ ...settings, ...patch }),
    snooze,
    respond(id, action, source) {
      if (line === null || line.id !== id || focus.state !== 'on' || line.session !== focus.startedAt || !lineActions(line.kind).includes(action)) return;
      if (action === 'take-a-break') return end(source);
      setLine(null);
      if (action === 'no-more-today') snooze('tomorrow');
      else changed();
    },
    speak(kind, now) {
      if (focus.state !== 'on') throw new Error('[orca] she has nothing to say about a session that is not running');
      const day = localDay(now);
      const count = given(now) + (kind === 'check-in' ? 1 : 0);
      saveRuntime({ ...runtime, day: kind === 'check-in' ? day : runtime.day, count: kind === 'check-in' ? count : runtime.count, lastSpokeAt: now, endAnnounced: runtime.endAnnounced || kind === 'end' });
      lineId = Math.max(lineId + 1, now);
      const text = kind === 'end' ? END_LINE : CHECK_IN_LINES[(count - 1) % CHECK_IN_LINES.length]!;
      const next: FocusLine = { id: lineId, kind, text, session: focus.startedAt };
      setLine(next);
      changed();
      return next;
    },
    note() {
      if (focus.state !== 'on') return null;
      if (focus.endsAt === null) return { startedAt: focus.startedAt, minutes: null, left: null };
      return { startedAt: focus.startedAt, minutes: Math.round((focus.endsAt - focus.startedAt) / minuteMs), left: Math.ceil((focus.endsAt - clock()) / minuteMs) };
    },
  };
}
