import type { ActivityEvent, ActivityRecord, InteractionTarget, ModuleId } from './events';
import { describeActivity, type ModuleNames } from './labels';

/**
 * Activity history as pure data and pure functions. No zustand, no DOM: the
 * browser store (history.ts) and the desktop main process fold with the same code.
 */

export interface TimelineEntry {
  readonly id: string;
  readonly at: number;
  readonly type: ActivityEvent['type'];
  readonly label: string;
}

/** Local calendar day, e.g. "2026-12-09". */
export type DayKey = string;

export interface HistoryState {
  entries: TimelineEntry[];
  /** Visible, non-idle milliseconds per module per day. Measured on this device only. */
  moduleTime: Record<DayKey, Record<ModuleId, number>>;
  daysActive: DayKey[];
  modulesVisited: ModuleId[];
  interactions: InteractionTarget[];
  tasksCompleted: number;
}

const RETENTION_DAYS = 14;
const MAX_ENTRIES = 400;

export const dayKey = (at: number): DayKey => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const initialHistory: HistoryState = {
  entries: [],
  moduleTime: {},
  daysActive: [],
  modulesVisited: [],
  interactions: [],
  tasksCompleted: 0,
};

const addUnique = <T,>(list: T[], value: T) => (list.includes(value) ? list : [...list, value]);

/** Entries and module time past retention go; the counters milestones read stay. Folding prunes too, but history must also age while nothing is folded. */
export function pruneHistory(state: HistoryState, now: number): HistoryState {
  const cutoff = now - RETENTION_DAYS * 86_400_000;
  const keepDay = dayKey(cutoff);
  return {
    ...state,
    entries: state.entries.filter((e) => e.at >= cutoff).slice(-MAX_ENTRIES),
    moduleTime: Object.fromEntries(Object.entries(state.moduleTime).filter(([day]) => day >= keepDay)),
  };
}

/** Events that mean the person is here, as opposed to background reminders or plumbing. */
const PRESENCE: ReadonlySet<ActivityEvent['type']> = new Set([
  'session.started', 'session.resumed', 'route.changed', 'editing.started',
  'reading.started', 'avatar.interacted', 'task.completed', 'user.active',
]);

/** Folds one activity record into history. */
export function reduceHistory(state: HistoryState, { event, at }: ActivityRecord, modules: ModuleNames): HistoryState {
  const label = describeActivity(event, modules);
  const next: HistoryState = { ...state };
  if (PRESENCE.has(event.type)) next.daysActive = addUnique(state.daysActive, dayKey(at)).slice(-366);
  if (label) next.entries = [...state.entries, { id: crypto.randomUUID(), at, type: event.type, label }];
  if (event.type === 'route.changed') next.modulesVisited = addUnique(state.modulesVisited, event.module);
  if (event.type === 'avatar.interacted') next.interactions = addUnique(state.interactions, event.target);
  if (event.type === 'task.completed') next.tasksCompleted = state.tasksCompleted + 1;
  return pruneHistory(next, at);
}

const startOfNextDay = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

/** Adds a span of active time, split at local midnight so each day gets its own share. */
export function addModuleTime(state: HistoryState, module: ModuleId, from: number, to: number): HistoryState {
  let moduleTime = state.moduleTime;
  for (let start = from; start < to; start = startOfNextDay(start)) {
    const end = Math.min(to, startOfNextDay(start));
    const day = dayKey(start);
    const totals = moduleTime[day] ?? {};
    // Own properties only: a module id such as `constructor` must not read Object.prototype.
    const before = Object.hasOwn(totals, module) ? (totals[module] ?? 0) : 0;
    moduleTime = { ...moduleTime, [day]: { ...totals, [module]: before + (end - start) } };
  }
  return moduleTime === state.moduleTime ? state : { ...state, moduleTime };
}

/** Which window a record came from. A browser tab is one window; the desktop app has a world and a companion. */
export type WindowId = string;

/** The module on screen in the window that showed it, and since when it has been counted. */
export interface ModuleSpan {
  readonly window: WindowId;
  readonly module: ModuleId;
  readonly since: number;
  readonly paused: boolean;
}

/** History plus the span being measured right now. */
export interface ActivityLog {
  readonly history: HistoryState;
  readonly span: ModuleSpan | null;
}

/**
 * Folds one record from `window` into the log. Module time accrues only while
 * the module is on screen in its own window and that window is not idle, so
 * the figure is honest active time. Idle and return signals from another
 * window never pause or resume the span.
 */
export function foldActivity(log: ActivityLog, record: ActivityRecord, modules: ModuleNames, window: WindowId): ActivityLog {
  const { event, at } = record;
  let history = reduceHistory(log.history, record, modules);
  let span = log.span;
  const flushUntil = (end: number) => {
    if (span && !span.paused) history = addModuleTime(history, span.module, span.since, Math.min(end, at));
  };
  if (event.type === 'route.changed') {
    flushUntil(at);
    span = { window, module: event.module, since: at, paused: false };
  } else if (span?.window === window) {
    if (event.type === 'user.idle') {
      flushUntil(event.lastActiveAt);
      span = { ...span, paused: true };
    } else if ((event.type === 'user.active' || event.type === 'session.resumed') && span.paused) {
      span = { ...span, since: at, paused: false };
    }
  }
  return { history, span };
}

/** The window went away: its span counts up to `at`, then stops. */
export function closeWindow(log: ActivityLog, window: WindowId, at: number): ActivityLog {
  const span = log.span;
  if (span?.window !== window) return log;
  return { history: span.paused ? log.history : addModuleTime(log.history, span.module, span.since, at), span: null };
}

/** Forgets the timeline and module time. A running span restarts at `now`, so time from before the clear is never written back. */
export function clearLog(log: ActivityLog, now: number): ActivityLog {
  return { history: { ...log.history, entries: [], moduleTime: {} }, span: log.span && { ...log.span, since: now } };
}

export function pauseSpan(log: ActivityLog, at: number): ActivityLog {
  const span = log.span;
  if (!span || span.paused) return log;
  return { history: addModuleTime(log.history, span.module, span.since, at), span: { ...span, paused: true } };
}
