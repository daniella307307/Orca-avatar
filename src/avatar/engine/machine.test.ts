import type { ActivityEvent } from '../../activity/events';
import { currentState, DEDUPE_WINDOW_MS, initialMachine, step, type MachineState } from './machine';
import { ONE_SHOT_MS, SUSTAIN_TIMEOUT_MS } from './states';

const feed = (m: MachineState, event: ActivityEvent, at: number) => step(m, { type: 'activity', record: { event, at } });
const tick = (m: MachineState, at: number) => step(m, { type: 'tick', at });

describe('avatar state machine', () => {
  it('rests in idle with no activity', () => {
    expect(currentState(initialMachine)).toBe('idle');
  });

  it.each([
    [{ type: 'session.started' }, 'greeting'],
    [{ type: 'session.resumed' }, 'greeting'],
    [{ type: 'route.changed', module: 'tasks' }, 'exploring'],
    [{ type: 'avatar.interacted', target: 'orb' }, 'interacting'],
    [{ type: 'notification.received', category: 'reminder' }, 'notification'],
    [{ type: 'task.completed' }, 'celebrating'],
    [{ type: 'editing.started' }, 'working'],
    [{ type: 'reading.started' }, 'reading'],
    [{ type: 'request.started', requestId: 'a' }, 'thinking'],
  ] as const)('maps %o to %s', (event, expected) => {
    expect(currentState(feed(initialMachine, event as ActivityEvent, 0))).toBe(expected);
  });

  it('falls back to the sustained activity when a performance finishes', () => {
    let m = feed(initialMachine, { type: 'editing.started' }, 0);
    m = feed(m, { type: 'route.changed', module: 'tasks' }, 10);
    expect(currentState(m)).toBe('exploring');
    m = tick(m, 10 + ONE_SHOT_MS.exploring);
    expect(currentState(m)).toBe('working');
    expect(m.ended).toMatchObject({ state: 'exploring', reason: 'finished' });
    m = feed(m, { type: 'editing.ended' }, 5000);
    expect(currentState(m)).toBe('idle');
  });

  it('lets a higher priority performance interrupt and reports the interruption', () => {
    let m = feed(initialMachine, { type: 'route.changed', module: 'home' }, 0);
    m = feed(m, { type: 'task.completed' }, 100);
    expect(currentState(m)).toBe('celebrating');
    expect(m.ended).toMatchObject({ state: 'exploring', reason: 'interrupted' });
  });

  it('queues a lower priority performance and plays it next', () => {
    let m = feed(initialMachine, { type: 'task.completed' }, 0);
    m = feed(m, { type: 'route.changed', module: 'home' }, 100);
    expect(currentState(m)).toBe('celebrating');
    m = step(m, { type: 'finished', token: m.performing!.token, at: 500 });
    expect(currentState(m)).toBe('exploring');
  });

  it('keeps the more important of two queued performances', () => {
    let m = feed(initialMachine, { type: 'task.completed' }, 0);
    m = feed(m, { type: 'notification.received', category: 'system' }, 10);
    m = feed(m, { type: 'route.changed', module: 'home' }, 20);
    expect(m.queued).toBe('notification');
  });

  it('ignores duplicate events inside the dedupe window', () => {
    let m = feed(initialMachine, { type: 'route.changed', module: 'home' }, 0);
    const token = m.performing!.token;
    m = feed(m, { type: 'route.changed', module: 'home' }, DEDUPE_WINDOW_MS - 1);
    expect(m.performing!.token).toBe(token);
    m = tick(m, ONE_SHOT_MS.exploring + 1);
    m = feed(m, { type: 'route.changed', module: 'home' }, ONE_SHOT_MS.exploring + DEDUPE_WINDOW_MS + 5);
    expect(m.performing!.token).toBe(token + 1);
  });

  it('ignores a stale finish signal from an interrupted clip', () => {
    let m = feed(initialMachine, { type: 'route.changed', module: 'home' }, 0);
    const stale = m.performing!.token;
    m = feed(m, { type: 'task.completed' }, 10);
    expect(step(m, { type: 'finished', token: stale, at: 20 }).performing).toBe(m.performing);
  });

  it('thinks until every pending request settles', () => {
    let m = feed(initialMachine, { type: 'request.started', requestId: 'a' }, 0);
    m = feed(m, { type: 'request.started', requestId: 'b' }, 0);
    m = feed(m, { type: 'request.settled', requestId: 'a' }, 10);
    expect(currentState(m)).toBe('thinking');
    m = feed(m, { type: 'request.settled', requestId: 'b' }, 20);
    expect(currentState(m)).toBe('idle');
  });

  it('times out a sustained state whose end event was lost', () => {
    let m = feed(initialMachine, { type: 'reading.started' }, 0);
    m = tick(m, SUSTAIN_TIMEOUT_MS.reading);
    expect(currentState(m)).toBe('idle');
  });

  it('rests while the user is away and resumes the activity on return', () => {
    let m = feed(initialMachine, { type: 'reading.started' }, 0);
    m = feed(m, { type: 'user.idle', lastActiveAt: 0 }, 60_000);
    expect(currentState(m)).toBe('idle');
    m = feed(m, { type: 'user.active' }, 61_000);
    expect(currentState(m)).toBe('reading');
  });

  it('greets after a long absence and lets stale activity expire', () => {
    let m = feed(initialMachine, { type: 'editing.started' }, 0);
    m = feed(m, { type: 'user.idle', lastActiveAt: 0 }, 60_000);
    m = feed(m, { type: 'session.resumed' }, 4_000_000);
    expect(currentState(m)).toBe('greeting');
    m = tick(m, 4_000_000 + ONE_SHOT_MS.greeting);
    expect(currentState(m)).toBe('idle');
  });

  it('returns the same state object for no-op inputs', () => {
    const m = feed(initialMachine, { type: 'editing.started' }, 0);
    expect(tick(m, 1)).toBe(m);
    expect(feed(m, { type: 'editing.started' }, 2)).toBe(m);
    expect(feed(m, { type: 'user.active' }, 3)).toBe(m);
    expect(feed(m, { type: 'request.settled', requestId: 'never-started' }, 4)).toBe(m);
  });
});
