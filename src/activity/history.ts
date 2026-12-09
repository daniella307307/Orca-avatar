import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage } from '../platform/storage';
import type { ActivityBus } from './bus';
import type { ActivityEvent, ActivityRecord, InteractionTarget, ModuleId } from './events';
import { describeActivity, type ModuleNames } from './labels';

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

const initial: HistoryState = {
  entries: [],
  moduleTime: {},
  daysActive: [],
  modulesVisited: [],
  interactions: [],
  tasksCompleted: 0,
};

export const useActivityHistory = create<HistoryState>()(
  persist(() => initial, { name: 'orca.activity.v1', storage: jsonStorage }),
);

const addUnique = <T,>(list: T[], value: T) => (list.includes(value) ? list : [...list, value]);

function prune(state: HistoryState, now: number): Pick<HistoryState, 'entries' | 'moduleTime'> {
  const cutoff = now - RETENTION_DAYS * 86_400_000;
  const keepDay = dayKey(cutoff);
  return {
    entries: state.entries.filter((e) => e.at >= cutoff).slice(-MAX_ENTRIES),
    moduleTime: Object.fromEntries(Object.entries(state.moduleTime).filter(([day]) => day >= keepDay)),
  };
}

/** Events that mean the person is here, as opposed to background reminders or plumbing. */
const PRESENCE: ReadonlySet<ActivityEvent['type']> = new Set([
  'session.started', 'session.resumed', 'route.changed', 'editing.started',
  'reading.started', 'avatar.interacted', 'task.completed', 'user.active',
]);

/** Pure reducer: folds one activity record into history. Exported for tests. */
export function reduceHistory(state: HistoryState, { event, at }: ActivityRecord, modules: ModuleNames): HistoryState {
  const label = describeActivity(event, modules);
  let next: HistoryState = { ...state };
  if (PRESENCE.has(event.type)) next.daysActive = addUnique(state.daysActive, dayKey(at)).slice(-366);
  if (label) next.entries = [...state.entries, { id: crypto.randomUUID(), at, type: event.type, label }];
  if (event.type === 'route.changed') next.modulesVisited = addUnique(state.modulesVisited, event.module);
  if (event.type === 'avatar.interacted') next.interactions = addUnique(state.interactions, event.target);
  if (event.type === 'task.completed') next.tasksCompleted = state.tasksCompleted + 1;
  next = { ...next, ...prune(next, at) };
  return next;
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
    moduleTime = { ...moduleTime, [day]: { ...totals, [module]: (totals[module] ?? 0) + (end - start) } };
  }
  return moduleTime === state.moduleTime ? state : { ...state, moduleTime };
}

/** The span currently being measured. Module-level so clearing history can restart it. */
let tracking: { module: ModuleId; since: number; paused: boolean } | null = null;

export function clearActivityHistory(now = Date.now()) {
  if (tracking) tracking.since = now;
  useActivityHistory.setState({ entries: [], moduleTime: {} });
}

/**
 * Subscribes history to a bus. Module time only accrues while a module is on
 * screen and the user is not idle, so the figure is honest active time.
 */
export function connectHistory(bus: ActivityBus, modules: ModuleNames): () => void {
  tracking = null;
  const unsubscribe = bus.subscribe((record) => {
    const { event, at } = record;
    useActivityHistory.setState((s) => {
      let state = reduceHistory(s, record, modules);
      const flushUntil = (end: number) => {
        if (tracking && !tracking.paused) state = addModuleTime(state, tracking.module, tracking.since, Math.min(end, at));
      };
      if (event.type === 'route.changed') {
        flushUntil(at);
        tracking = { module: event.module, since: at, paused: false };
      } else if (event.type === 'user.idle') {
        flushUntil(event.lastActiveAt);
        if (tracking) tracking.paused = true;
      } else if ((event.type === 'user.active' || event.type === 'session.resumed') && tracking?.paused) {
        tracking = { ...tracking, since: at, paused: false };
      }
      return state;
    });
  });
  return () => {
    unsubscribe();
    tracking = null;
  };
}
