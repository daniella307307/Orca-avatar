import type { ActivityEvent } from './events';
import { clearLog, closeWindow, foldActivity, initialHistory, type ActivityLog, type WindowId } from './historyLog';

const modules = { diary: 'Diary', dreams: 'Dreams' };
const t0 = new Date(2026, 11, 9, 10).getTime();
const min = 60_000;
const start: ActivityLog = { history: initialHistory, span: null };

const fold = (steps: [WindowId, number, ActivityEvent][], log = start) =>
  steps.reduce((l, [window, at, event]) => foldActivity(l, { event, at }, modules, window), log);
const diaryTime = (log: ActivityLog) => log.history.moduleTime['2026-12-09']?.diary;

describe('activity log across windows', () => {
  it('pauses and resumes a span only on idle signals from the window that shows the module', () => {
    const log = fold([
      ['world', t0, { type: 'route.changed', module: 'diary' }],
      ['companion', t0 + 5 * min, { type: 'user.idle', lastActiveAt: t0 + 4 * min }],
      ['companion', t0 + 6 * min, { type: 'user.active' }],
      ['world', t0 + 11 * min, { type: 'user.idle', lastActiveAt: t0 + 10 * min }],
      ['companion', t0 + 20 * min, { type: 'user.active' }],
      ['world', t0 + 30 * min, { type: 'user.active' }],
      ['world', t0 + 35 * min, { type: 'route.changed', module: 'dreams' }],
    ]);
    expect(diaryTime(log)).toBe(15 * min);
  });

  it('counts the span up to the moment its window closes, then stops', () => {
    const open = fold([['world', t0, { type: 'route.changed', module: 'diary' }]]);
    expect(closeWindow(open, 'companion', t0 + 3 * min)).toBe(open);
    const closed = closeWindow(open, 'world', t0 + 7 * min);
    expect(diaryTime(closed)).toBe(7 * min);
    const later = fold([['companion', t0 + 30 * min, { type: 'avatar.interacted', target: 'avatar' }]], closed);
    expect(diaryTime(later)).toBe(7 * min);
  });

  it('does not count time from before a clear', () => {
    const open = fold([['world', t0, { type: 'route.changed', module: 'diary' }]]);
    const cleared = clearLog(open, t0 + 20 * min);
    expect(cleared.history.entries).toEqual([]);
    const log = fold([['world', t0 + 25 * min, { type: 'route.changed', module: 'dreams' }]], cleared);
    expect(diaryTime(log)).toBe(5 * min);
  });

  it('reads module names and totals as own properties only, so an id such as constructor counts like any other', () => {
    const log = fold([
      ['world', t0, { type: 'route.changed', module: 'constructor' }],
      ['world', t0 + 2 * min, { type: 'route.changed', module: '__proto__' }],
      ['world', t0 + 5 * min, { type: 'route.changed', module: 'diary' }],
    ]);
    const day = log.history.moduleTime['2026-12-09'] ?? {};
    expect(Object.entries(day)).toEqual([
      ['constructor', 2 * min],
      ['__proto__', 3 * min],
    ]);
    expect(log.history.entries.map((e) => e.label)).toEqual(['Visited a module', 'Visited a module', 'Visited Diary']);
  });
});
