import type { ActivityEvent } from './events';
import { createActivityBus } from './bus';
import { clearActivityHistory, connectHistory, useActivityHistory } from './history';
import { addModuleTime, reduceHistory, type HistoryState } from './historyLog';

const empty: HistoryState = { entries: [], moduleTime: {}, daysActive: [], modulesVisited: [], interactions: [], tasksCompleted: 0 };
const modules = { tasks: 'Tasks' };
const fold = (events: ActivityEvent[], start = Date.UTC(2026, 11, 9, 9)) =>
  events.reduce((s, event, i) => reduceHistory(s, { event, at: start + i * 1000 }, modules), empty);

describe('activity history', () => {
  it('records generic labels only', () => {
    const s = fold([{ type: 'route.changed', module: 'tasks' }, { type: 'task.completed' }, { type: 'notification.received', category: 'reminder' }]);
    expect(s.entries.map((e) => e.label)).toEqual(['Visited Tasks', 'Made a dream come true', 'Received a reminder']);
  });

  it('skips plumbing events in the timeline', () => {
    const s = fold([{ type: 'user.idle', lastActiveAt: 0 }, { type: 'request.started', requestId: 'x' }, { type: 'editing.ended' }]);
    expect(s.entries).toHaveLength(0);
  });

  it('tracks milestone counters', () => {
    const s = fold([{ type: 'task.completed' }, { type: 'task.completed' }, { type: 'avatar.interacted', target: 'orb' }, { type: 'avatar.interacted', target: 'orb' }]);
    expect(s.tasksCompleted).toBe(2);
    expect(s.interactions).toEqual(['orb']);
  });

  it('forgets entries older than the retention window', () => {
    const old = reduceHistory(empty, { event: { type: 'task.completed' }, at: Date.UTC(2026, 0, 1) }, modules);
    const s = reduceHistory(old, { event: { type: 'task.completed' }, at: Date.UTC(2026, 11, 9) }, modules);
    expect(s.entries).toHaveLength(1);
  });

  it('counts a day as active only when the person did something', () => {
    expect(fold([{ type: 'notification.received', category: 'reminder' }]).daysActive).toEqual([]);
    expect(fold([{ type: 'route.changed', module: 'tasks' }]).daysActive).toHaveLength(1);
  });

  it('gives every entry a unique id, even in the same millisecond at the cap', () => {
    const at = Date.UTC(2026, 11, 9);
    let s = empty;
    for (let i = 0; i < 405; i++) s = reduceHistory(s, { event: { type: 'task.completed' }, at }, modules);
    expect(new Set(s.entries.map((e) => e.id)).size).toBe(s.entries.length);
  });

  it('splits active time at local midnight', () => {
    const late = new Date(2026, 11, 9, 23, 30).getTime();
    const s = addModuleTime(empty, 'tasks', late, late + 60 * 60_000);
    expect(s.moduleTime['2026-12-09']?.tasks).toBe(30 * 60_000);
    expect(s.moduleTime['2026-12-10']?.tasks).toBe(30 * 60_000);
  });
});

describe('module time tracking', () => {
  const t0 = new Date(2026, 11, 9, 10).getTime();
  const min = 60_000;

  beforeEach(() => useActivityHistory.setState(empty));

  it('excludes the idle detection window and resumes on return', () => {
    let now = t0;
    const timed = createActivityBus(() => now);
    const stop = connectHistory(timed, modules);
    timed.emit({ type: 'route.changed', module: 'tasks' });
    now = t0 + 11 * min;
    timed.emit({ type: 'user.idle', lastActiveAt: t0 + 10 * min });
    now = t0 + 30 * min;
    timed.emit({ type: 'user.active' });
    now = t0 + 35 * min;
    timed.emit({ type: 'route.changed', module: 'home' });
    expect(useActivityHistory.getState().moduleTime['2026-12-09']?.tasks).toBe(15 * min);
    stop();
  });

  it('does not write back time from before a clear', () => {
    let now = t0;
    const bus = createActivityBus(() => now);
    const stop = connectHistory(bus, modules);
    bus.emit({ type: 'route.changed', module: 'tasks' });
    now = t0 + 20 * min;
    clearActivityHistory(now);
    now = t0 + 25 * min;
    bus.emit({ type: 'route.changed', module: 'home' });
    expect(useActivityHistory.getState().moduleTime['2026-12-09']?.tasks).toBe(5 * min);
    stop();
  });
});
