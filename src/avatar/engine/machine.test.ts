import type { ActivityEvent } from '../../activity/events';
import { currentState, DEDUPE_WINDOW_MS, initialMachine, step, type MachineState } from './machine';
import { CONVERSATION_TIMEOUT_MS, ONE_SHOT_MS, SUSTAIN_TIMEOUT_MS, type ConversationMode } from './states';

const feed = (m: MachineState, event: ActivityEvent, at: number) => step(m, { type: 'activity', record: { event, at } });
const talk = (m: MachineState, mode: ConversationMode | null, at: number) => step(m, { type: 'conversation', mode, at });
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

  describe('conversation', () => {
    it.each(['listening', 'thinking', 'talking'] as const)('shows %s while the conversation is in that mode, and idle once it ends', (mode) => {
      let m = talk(initialMachine, mode, 0);
      expect(currentState(m)).toBe(mode);
      m = talk(m, null, 10);
      expect(currentState(m)).toBe('idle');
    });

    it('lets a one-shot performance play over her talking, then goes back to talking', () => {
      let m = talk(initialMachine, 'talking', 0);
      m = feed(m, { type: 'task.completed' }, 10);
      expect(currentState(m)).toBe('celebrating');
      m = tick(m, 10 + ONE_SHOT_MS.celebrating);
      expect(currentState(m)).toBe('talking');
    });

    it('beats resting, and the rest comes back when the conversation ends', () => {
      let m = feed(initialMachine, { type: 'user.idle', lastActiveAt: 0 }, 0);
      m = talk(m, 'listening', 5);
      expect(currentState(m)).toBe('listening');
      m = talk(m, null, 6);
      expect(currentState(m)).toBe('idle');
      m = feed(m, { type: 'reading.started' }, 7);
      expect(currentState(m)).toBe('idle');
      m = feed(m, { type: 'user.active' }, 8);
      expect(currentState(m)).toBe('reading');
    });

    it('beats thinking from requests and working', () => {
      let m = feed(initialMachine, { type: 'editing.started' }, 0);
      m = feed(m, { type: 'request.started', requestId: 'a' }, 0);
      m = talk(m, 'listening', 1);
      expect(currentState(m)).toBe('listening');
      m = talk(m, null, 2);
      expect(currentState(m)).toBe('thinking');
    });

    it('does not restart its clock when the same mode arrives again', () => {
      const m = talk(initialMachine, 'talking', 0);
      expect(talk(m, 'talking', 50_000)).toBe(m);
      expect(talk(initialMachine, null, 1)).toBe(initialMachine);
    });

    it('lets go of a mode whose end was lost', () => {
      let m = talk(initialMachine, 'talking', 0);
      m = tick(m, CONVERSATION_TIMEOUT_MS.talking - 1);
      expect(currentState(m)).toBe('talking');
      m = tick(m, CONVERSATION_TIMEOUT_MS.talking);
      expect(currentState(m)).toBe('idle');
    });
  });
});
