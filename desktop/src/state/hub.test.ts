// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActivityEvent } from '../../../src/activity/events';
import { initialHistory, reduceHistory, type HistoryState } from '../../../src/activity/historyLog';
import type { IpcEvents } from '../../../src/platform/contract';
import { openDatabase, type Database } from './db';
import { createStateHub, HISTORY_KEY, type Peer } from './hub';
import { RESUME_AFTER_MS } from './presence';

const modules = { diary: 'Diary', dreams: 'Dreams', muse: 'Your twin’s world' };
const t0 = new Date(2026, 11, 9, 10).getTime();
const min = 60_000;

type Message = { [K in keyof IpcEvents]: { channel: K; payload: IpcEvents[K] } }[keyof IpcEvents];
interface FakeWindow extends Peer {
  /** Whether the window is on screen. Test windows start hidden. */
  onScreen: boolean;
  readonly inbox: Message[];
  readonly relayed: () => ActivityEvent[];
  readonly changes: () => string[];
}

const fakeWindow = (id: number): FakeWindow => {
  const inbox: Message[] = [];
  const window: FakeWindow = {
    id,
    onScreen: false,
    inbox,
    send: (channel, payload) => inbox.push({ channel, payload } as Message),
    shown: () => window.onScreen,
    relayed: () => inbox.flatMap((m) => (m.channel === 'orca:activity-relay' ? [m.payload.event] : [])),
    changes: () => inbox.flatMap((m) => (m.channel === 'orca:state-changed' ? [m.payload.key] : [])),
  };
  return window;
};

let dbs: Database[] = [];
afterEach(() => {
  dbs.forEach((d) => d.close());
  dbs = [];
  vi.restoreAllMocks();
});

function setup(db = openDatabase(':memory:')) {
  dbs.push(db);
  let now = t0;
  let ids = 0;
  const hub = createStateHub({ kv: db.kv, modules, clock: () => now, newId: () => `n${++ids}` });
  const world = fakeWindow(1);
  const companion = fakeWindow(2);
  hub.connect(world);
  hub.connect(companion);
  const at = (t: number) => (now = t);
  const send = (from: FakeWindow, t: number, event: ActivityEvent) => {
    at(t);
    hub.activity(from.id, { event, at: t });
  };
  const history = (): HistoryState => JSON.parse(db.kv.get(HISTORY_KEY) ?? '{"state":{}}').state;
  return { db, hub, world, companion, at, send, history };
}

const comparable = (h: HistoryState) => ({ ...h, entries: h.entries.map(({ at, type, label }) => ({ at, type, label })) });

describe('shared values', () => {
  it('commits a write, acknowledges it to the writer and sends it to every other window', () => {
    const { db, hub, world, companion } = setup();
    hub.write(world.id, { key: 'orca.closet.v1', value: '{"state":{"current":{}}}' });
    expect(db.kv.get('orca.closet.v1')).toBe('{"state":{"current":{}}}');
    expect(world.inbox).toEqual([{ channel: 'orca:state-ack', payload: { key: 'orca.closet.v1', committed: true } }]);
    expect(companion.inbox).toEqual([{ channel: 'orca:state-changed', payload: { revision: 1, key: 'orca.closet.v1', value: '{"state":{"current":{}}}' } }]);
    hub.write(companion.id, { key: 'orca.closet.v1', value: null });
    expect(db.kv.get('orca.closet.v1')).toBeNull();
    expect(world.inbox.at(-1)).toEqual({ channel: 'orca:state-changed', payload: { revision: 2, key: 'orca.closet.v1', value: null } });
  });

  it('refuses keys a page must not write, and answers each with what main holds, never a shell setting', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { db, hub, world, companion } = setup();
    db.kv.set('shell.companion.visible', 'true');
    db.kv.set(HISTORY_KEY, 'history');
    db.kv.set('orca.me.v1', 'me');
    for (const key of ['shell.companion.visible', HISTORY_KEY, 'orca.', '../etc', 'ORCA.me.v1']) hub.write(world.id, { key, value: 'x' });
    hub.write(world.id, { key: 'orca.me.v1', value: 42 });
    expect(db.kv.entries()).toEqual([[HISTORY_KEY, 'history'], ['orca.me.v1', 'me'], ['shell.companion.visible', 'true']]);
    expect(companion.changes()).toEqual([]);
    expect(world.inbox.filter((m) => m.channel === 'orca:state-ack').map((m) => m.payload)).toEqual([
      { key: 'shell.companion.visible', committed: false, value: null },
      { key: HISTORY_KEY, committed: false, value: 'history' },
      { key: 'orca.', committed: false, value: null },
      { key: '../etc', committed: false, value: null },
      { key: 'ORCA.me.v1', committed: false, value: null },
      { key: 'orca.me.v1', committed: false, value: 'me' },
    ]);
  });

  it('answers a write the database could not store with main’s value, and sends it to nobody else', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const db = openDatabase(':memory:');
    let full = false;
    const { hub, world, companion } = setup({
      ...db,
      kv: {
        ...db.kv,
        set: (key, value) => {
          if (full) throw new Error('database or disk is full');
          db.kv.set(key, value);
        },
      },
    });
    hub.write(world.id, { key: 'orca.me.v1', value: 'Ada' });
    full = true;
    expect(() => hub.write(world.id, { key: 'orca.me.v1', value: 'Bea' })).not.toThrow();
    expect(db.kv.get('orca.me.v1')).toBe('Ada');
    expect(world.inbox.filter((m) => m.channel === 'orca:state-ack').map((m) => m.payload)).toEqual([
      { key: 'orca.me.v1', committed: true },
      { key: 'orca.me.v1', committed: false, value: 'Ada' },
    ]);
    expect(companion.changes()).toEqual(['orca.me.v1']);
    expect(error).toHaveBeenCalled();
  });

  it('publishes a main-owned key to every window, one that wrote last included, and refuses any other key', () => {
    const { db, hub, world, companion } = setup();
    hub.write(world.id, { key: 'orca.me.v1', value: 'me' });
    hub.publish('orca.companion.shown', 'true');
    expect(db.kv.get('orca.companion.shown')).toBe('true');
    for (const w of [world, companion]) expect(w.inbox.at(-1)).toEqual({ channel: 'orca:state-changed', payload: { revision: 2, key: 'orca.companion.shown', value: 'true' } });
    expect(hub.connect(fakeWindow(3)).entries['orca.companion.shown']).toBe('true');
    expect(() => hub.publish('orca.me.v1', 'x')).toThrow();
    expect(db.kv.get('orca.me.v1')).toBe('me');
    // A page still cannot write it.
    hub.write(world.id, { key: 'orca.companion.shown', value: 'false' });
    expect(db.kv.get('orca.companion.shown')).toBe('true');
    expect(companion.changes()).toEqual(['orca.me.v1', 'orca.companion.shown']);
  });

  it('starts a window from every shared value and the current revision, never from shell settings', () => {
    const { db, hub, world } = setup();
    db.kv.set('shell.companion.bounds', '{"x":1}');
    hub.write(world.id, { key: 'orca.me.v1', value: 'me' });
    hub.write(world.id, { key: 'orca.dreams.v1', value: 'dreams' });
    expect(hub.connect(fakeWindow(3))).toEqual({ revision: 2, entries: { 'orca.dreams.v1': 'dreams', 'orca.me.v1': 'me' } });
  });

  it('claims a once-per-app effect for exactly one caller, also after a restart', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-hub-'));
    try {
      const file = path.join(dir, 'orca.db');
      const first = setup(openDatabase(file));
      expect([first.hub.claimOnce('welcome'), first.hub.claimOnce('welcome'), first.hub.claimOnce('nonsense')]).toEqual([true, false, false]);
      first.db.close();
      dbs = [];
      const second = setup(openDatabase(file));
      expect(second.hub.claimOnce('welcome')).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('activity history in main', () => {
  it('folds records from two windows, interleaved, to the same history as one stream', () => {
    const { send, world, companion, history } = setup();
    const steps: [FakeWindow, ActivityEvent][] = [
      [world, { type: 'session.started' }],
      [world, { type: 'route.changed', module: 'dreams' }],
      [companion, { type: 'avatar.interacted', target: 'avatar' }],
      [world, { type: 'task.completed' }],
      [companion, { type: 'avatar.interacted', target: 'avatar' }],
      [world, { type: 'notification.received', category: 'reminder' }],
      [world, { type: 'route.changed', module: 'diary' }],
      [world, { type: 'editing.started' }],
    ];
    steps.forEach(([from, event], i) => send(from, t0 + i * 1000, event));
    const oneStream = steps.reduce((h, [, event], i) => reduceHistory(h, { event, at: t0 + i * 1000 }, modules), initialHistory);
    const folded = history();
    expect(comparable({ ...folded, moduleTime: {} })).toEqual(comparable({ ...oneStream, moduleTime: {} }));
    expect(folded.tasksCompleted).toBe(1);
    expect(folded.entries.map((e) => e.label)).toEqual(['Opened ORCA', 'Visited Dreams', 'Said hello to your twin', 'Made a dream come true', 'Said hello to your twin', 'Received a reminder', 'Visited Diary', 'Wrote something']);
  });

  it('counts module time only from the world window, and only while the world itself is active', () => {
    const { send, at, hub, world, companion, history } = setup();
    send(world, t0, { type: 'route.changed', module: 'diary' });
    send(world, t0 + 11 * min, { type: 'user.idle', lastActiveAt: t0 + 10 * min });
    // Clicking the companion while the diary sits idle is not time spent in the diary.
    send(companion, t0 + 12 * min, { type: 'user.active' });
    send(companion, t0 + 13 * min, { type: 'avatar.interacted', target: 'avatar' });
    send(world, t0 + 20 * min, { type: 'user.active' });
    at(t0 + 25 * min);
    hub.disconnect(world.id);
    expect(history().moduleTime['2026-12-09']).toEqual({ diary: 15 * min });
  });

  it('clears on command and tells every window', () => {
    const { send, hub, world, companion, history } = setup();
    send(world, t0, { type: 'task.completed' });
    const before = companion.changes().length;
    hub.clearHistory();
    expect(history().entries).toEqual([]);
    expect(history().tasksCompleted).toBe(1);
    expect(companion.changes().length).toBe(before + 1);
    expect(world.changes().at(-1)).toBe(HISTORY_KEY);
  });

  it('keeps history across a restart', () => {
    const { db, send, world } = setup();
    send(world, t0, { type: 'task.completed' });
    const again = createStateHub({ kv: db.kv, modules, clock: () => t0 + 1000 });
    again.connect(world);
    again.activity(world.id, { event: { type: 'task.completed' }, at: t0 + 1000 });
    expect(JSON.parse(db.kv.get(HISTORY_KEY)!).state.tasksCompleted).toBe(2);
  });

  it('drops malformed records and strips fields the contract does not define', () => {
    const { hub, world, companion, history } = setup();
    hub.activity(world.id, { event: { type: 'route.changed' } });
    hub.activity(world.id, { event: { type: 'diary.saved', text: 'my secret' } });
    hub.activity(world.id, 'nonsense');
    hub.activity(world.id, { event: { type: 'task.completed', text: 'my secret' } });
    expect(companion.relayed()).toEqual([{ type: 'task.completed' }]);
    expect(JSON.stringify(history())).not.toContain('secret');
    expect(history().entries.map((e) => e.type)).toEqual(['task.completed']);
  });

  it('takes a route only to a module main knows', () => {
    const { send, at, hub, world, companion, history } = setup();
    for (const module of ['constructor', '__proto__', 'toString', 'nowhere']) send(world, t0, { type: 'route.changed', module });
    send(world, t0 + min, { type: 'route.changed', module: 'diary' });
    at(t0 + 3 * min);
    hub.disconnect(world.id);
    expect(history().entries.map((e) => e.label)).toEqual(['Visited Diary']);
    expect(history().modulesVisited).toEqual(['diary']);
    expect(history().moduleTime['2026-12-09']).toEqual({ diary: 2 * min });
    expect(companion.relayed()).toEqual([{ type: 'route.changed', module: 'diary' }]);
  });
});

describe('activity history while recording is paused or off', () => {
  it('writes nothing new, still relays the moment to the other window, and picks up again when resumed', () => {
    const { send, hub, world, companion, history } = setup();
    send(world, t0, { type: 'task.completed' });
    const written = JSON.stringify(history());
    hub.setRecording(false);
    send(world, t0 + 1000, { type: 'task.completed' });
    send(companion, t0 + 2000, { type: 'avatar.interacted', target: 'lamp' });
    hub.announce('reminder', 'Call Mum', 'Now');
    expect(JSON.stringify(history())).toBe(written);
    expect(companion.relayed().filter((e) => e.type === 'task.completed')).toHaveLength(2);
    expect(world.relayed().some((e) => e.type === 'avatar.interacted')).toBe(true);
    hub.setRecording(true);
    send(world, t0 + 3000, { type: 'task.completed' });
    expect(history().tasksCompleted).toBe(2);
  });

  it('keeps the time counted before the pause, and counts none during it', () => {
    const { send, at, hub, world, history } = setup();
    send(world, t0, { type: 'route.changed', module: 'diary' });
    at(t0 + 5 * min);
    hub.setRecording(false);
    at(t0 + 30 * min);
    hub.setRecording(true);
    at(t0 + 40 * min);
    hub.disconnect(world.id);
    expect(history().moduleTime['2026-12-09']).toEqual({ diary: 5 * min });
  });

  it('still forgets what is older than 14 days: a day-0 entry is gone after 15 days', () => {
    const { send, at, hub, world, history } = setup();
    send(world, t0, { type: 'route.changed', module: 'diary' });
    at(t0 + min);
    hub.setRecording(false);
    at(t0 + 15 * 86_400_000);
    hub.prune();
    expect(history().entries).toEqual([]);
    expect(history().moduleTime).toEqual({});
    expect(history().modulesVisited).toEqual(['diary']);
  });

  it('can still be cleared while it is off', () => {
    const { db, send, world, hub } = setup();
    send(world, t0, { type: 'task.completed' });
    hub.setRecording(false);
    hub.clearHistory();
    expect(JSON.parse(db.kv.get(HISTORY_KEY)!).state.entries).toEqual([]);
  });
});

describe('one event stream for every avatar', () => {
  it('relays what the person did to the other windows only, never back, and keeps per-window plumbing local', () => {
    const { send, world, companion } = setup();
    send(world, t0, { type: 'session.started' });
    send(world, t0 + 1, { type: 'request.started', requestId: 'r1' });
    send(world, t0 + 2, { type: 'task.completed' });
    send(world, t0 + 3, { type: 'editing.started' });
    send(companion, t0 + 4, { type: 'avatar.interacted', target: 'avatar' });
    expect(companion.relayed()).toEqual([{ type: 'task.completed' }, { type: 'editing.started' }]);
    expect(world.relayed()).toEqual([{ type: 'avatar.interacted', target: 'avatar' }]);
  });

  it('sends the person’s idle only when every window is idle, to every window', () => {
    const { send, world, companion } = setup();
    send(world, t0 + 2 * min, { type: 'user.idle', lastActiveAt: t0 + min });
    expect(companion.relayed()).toEqual([]);
    send(companion, t0 + 4 * min, { type: 'user.idle', lastActiveAt: t0 + 3 * min });
    const away = { type: 'user.idle', lastActiveAt: t0 + 3 * min };
    expect(world.relayed()).toEqual([away]);
    expect(companion.relayed()).toEqual([away]);
    send(world, t0 + 5 * min, { type: 'user.active' });
    expect(companion.relayed()).toEqual([away, { type: 'user.active' }]);
    // The world going idle again while the companion is still idle: away again.
    send(world, t0 + 7 * min, { type: 'user.idle', lastActiveAt: t0 + 6 * min });
    expect(companion.relayed().at(-1)).toEqual({ type: 'user.idle', lastActiveAt: t0 + 6 * min });
  });

  it('treats a return after a long time away as coming back, in history and in every window', () => {
    const { send, world, companion, history } = setup();
    send(world, t0 + min, { type: 'user.idle', lastActiveAt: t0 });
    send(companion, t0 + min, { type: 'user.idle', lastActiveAt: t0 });
    send(companion, t0 + min + RESUME_AFTER_MS, { type: 'user.active' });
    expect(world.relayed().at(-1)).toEqual({ type: 'session.resumed' });
    expect(companion.relayed().at(-1)).toEqual({ type: 'session.resumed' });
    expect(history().entries.map((e) => e.label)).toEqual(['Came back to ORCA']);
  });
});

describe('notices main raises itself', () => {
  const inbox = (db: Database) => JSON.parse(db.kv.get('orca.notifications.v1') ?? 'null');

  it('adds an inbox entry on top of what the store saved, keeping its other fields, and every window rehydrates', () => {
    const { db, hub, world, companion, at } = setup();
    const saved = { id: 'old', category: 'system', title: 'Welcome', body: 'hi', at: 1, read: true };
    db.kv.set('orca.notifications.v1', JSON.stringify({ state: { items: [saved] }, version: 0 }));
    at(t0 + min);
    hub.announce('reminder', 'Reminder', 'Water the plants');
    expect(inbox(db)).toEqual({
      state: { items: [{ id: 'n1', category: 'reminder', title: 'Reminder', body: 'Water the plants', at: t0 + min, read: false }, saved] },
      version: 0,
    });
    expect(world.changes()).toContain('orca.notifications.v1');
    expect(companion.changes()).toContain('orca.notifications.v1');
  });

  it('starts a list when there is none or it is damaged, and keeps the newest hundred', () => {
    const { db, hub } = setup();
    hub.announce('reminder', 'Reminder', 'first');
    expect(inbox(db).state.items.map((n: { body: string }) => n.body)).toEqual(['first']);
    db.kv.set('orca.notifications.v1', '{not json');
    hub.announce('reminder', 'Reminder', 'after damage');
    expect(inbox(db).state.items.map((n: { body: string }) => n.body)).toEqual(['after damage']);
    for (let i = 0; i < 120; i++) hub.announce('reminder', 'Reminder', `n${i}`);
    expect(inbox(db).state.items).toHaveLength(100);
    expect(inbox(db).state.items[0].body).toBe('n119');
  });

  it('only the category reaches history and the avatars, never the text', () => {
    const { hub, world, companion, history } = setup();
    world.onScreen = companion.onScreen = true;
    hub.announce('reminder', 'Reminder', 'a private thing');
    expect(world.relayed()).toEqual([{ type: 'notification.received', category: 'reminder' }]);
    expect(companion.relayed()).toEqual([{ type: 'notification.received', category: 'reminder' }]);
    expect(history().entries.map((e) => e.label)).toEqual(['Received a reminder']);
    expect(JSON.stringify(world.inbox.filter((m) => m.channel === 'orca:activity-relay'))).not.toContain('private');
  });

  it('with no window on screen, her line waits for the first window that asks, once', () => {
    const { hub, world } = setup();
    hub.announce('reminder', 'Reminder', 'one');
    hub.announce('reminder', 'Reminder', 'two');
    // She says one line for both; the inbox has both entries.
    expect(hub.takeHeld()).toEqual([{ event: { type: 'notification.received', category: 'reminder' }, at: t0 }]);
    expect(hub.takeHeld()).toEqual([]);

    world.onScreen = true;
    hub.announce('reminder', 'Reminder', 'seen live');
    expect(hub.takeHeld()).toEqual([]);
  });

  it('a hidden window gets no live line; the held line goes once to the first window that asks', () => {
    const { hub, world, companion, at } = setup();
    // The world is closed and the companion hidden: nobody can see her say it now.
    hub.disconnect(world.id);
    at(t0 + min);
    hub.announce('reminder', 'Reminder', 'while hidden');
    expect(companion.relayed()).toEqual([]);
    // She is shown again (the page asks when it comes on screen), or the world opens (the page asks at start).
    expect(hub.takeHeld()).toEqual([{ event: { type: 'notification.received', category: 'reminder' }, at: t0 + min }]);
    expect(hub.takeHeld()).toEqual([]);

    // With her on screen, she says the next one live and nothing is held for a window that opens later.
    companion.onScreen = true;
    const reopened = fakeWindow(3);
    hub.connect(reopened);
    hub.announce('reminder', 'Reminder', 'while shown');
    expect(companion.relayed()).toEqual([{ type: 'notification.received', category: 'reminder' }]);
    expect(reopened.relayed()).toEqual([]);
    expect(hub.takeHeld()).toEqual([]);
  });

  it('holds her line when every window has closed', () => {
    const { hub, world, companion } = setup();
    hub.disconnect(world.id);
    hub.disconnect(companion.id);
    hub.announce('reminder', 'Reminder', 'nobody here');
    expect(hub.takeHeld()).toHaveLength(1);
    expect(world.relayed()).toEqual([]);
  });

  it('main’s own write reaches every window, including the one that last wrote the key', () => {
    const { db, hub, world, companion } = setup();
    hub.write(world.id, { key: 'orca.dreams.v1', value: '{"state":{"dreams":[]},"version":0}' });
    hub.update('orca.dreams.v1', '{"state":{"dreams":[{"id":"d"}]},"version":0}');
    expect(db.kv.get('orca.dreams.v1')).toBe('{"state":{"dreams":[{"id":"d"}]},"version":0}');
    expect(world.changes()).toEqual(['orca.dreams.v1']);
    expect(companion.changes()).toEqual(['orca.dreams.v1', 'orca.dreams.v1']);
  });

  it('an event main raises reaches every avatar and history', () => {
    const { hub, world, companion, history } = setup();
    hub.raise({ type: 'task.completed' });
    expect(world.relayed()).toEqual([{ type: 'task.completed' }]);
    expect(companion.relayed()).toEqual([{ type: 'task.completed' }]);
    expect(history().entries.map((e) => e.label)).toEqual(['Made a dream come true']);
  });

  it('broadcast reaches every window', () => {
    const { hub, world, companion } = setup();
    hub.broadcast('orca:reminders-changed', [{ id: 'a', text: 't', dueAt: 1 }]);
    for (const w of [world, companion]) expect(w.inbox.at(-1)).toEqual({ channel: 'orca:reminders-changed', payload: [{ id: 'a', text: 't', dueAt: 1 }] });
  });
});
