import { randomUUID } from 'node:crypto';
import type { ActivityEvent, ActivityEventType, ActivityRecord, NotificationCategory } from '../../../src/activity/events';
import { clearLog, closeWindow, foldActivity, initialHistory, pauseSpan, pruneHistory, type ActivityLog, type HistoryState } from '../../../src/activity/historyLog';
import type { ModuleNames } from '../../../src/activity/labels';
import { NOTIFICATIONS_KEY } from '../../../src/modules/inbox/notification';
import { IPC, MAIN_OWNED_KEYS, ONCE_KEYS, SHARED_KEY, type IpcEvents, type OnceKey, type StateSnapshot } from '../../../src/platform/contract';
import type { Kv } from './db';
import { withInboxEntry } from './inbox';
import { initialPresence, stepPresence, type PeerId, type PresenceInput } from './presence';
import { parseActivityEvent } from './records';

export type { PeerId } from './presence';

/** A window, as the hub sees it: an id and a way to send it messages. */
export interface Peer {
  readonly id: PeerId;
  send<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void;
  /** Whether the window is on screen, so someone could see her react. */
  shown(): boolean;
}

export const HISTORY_KEY = 'orca.activity.v1';
/** A diary of 2000-character entries fits many times over; anything larger is a bug or abuse. */
export const MAX_VALUE_LENGTH = 8 * 1024 * 1024;

/**
 * Whether a window's event reaches the other windows' avatars. Content (what the
 * person did) is relayed. Per-window plumbing is not: `session.*` is one window's
 * lifecycle (relaying it would make every window greet whenever one opens),
 * `user.*` is one window's input state (main sends the person's presence instead),
 * and request ids are per-window counters that would collide in another engine.
 */
const RELAYED: Readonly<Record<ActivityEventType, boolean>> = {
  'session.started': false,
  'session.resumed': false,
  'route.changed': true,
  'editing.started': true,
  'editing.ended': true,
  'reading.started': true,
  'reading.ended': true,
  'avatar.interacted': true,
  'request.started': false,
  'request.settled': false,
  'notification.received': true,
  'task.completed': true,
  'user.idle': false,
  'user.active': false,
};

export interface StateHub {
  /** A window loaded (or reloaded). Returns everything it needs to start. */
  connect(peer: Peer): StateSnapshot;
  disconnect(id: PeerId): void;
  /**
   * A window's write. Committed and sent to every other window, then answered to the writer. A write main
   * does not store (refused, or the database failed) is answered too, with main's value for the key.
   */
  write(from: PeerId, raw: unknown): void;
  /** A window's activity record: folded into history, relayed, and counted toward presence. */
  activity(from: PeerId, raw: unknown): void;
  clearHistory(): void;
  /** Forgets what is past retention, whether or not recording is on. */
  prune(): void;
  /** While off, windows' records are still relayed, so she reacts in the moment, but none is folded into history. */
  setRecording(on: boolean): void;
  /** Main sets one of its own keys: committed, then sent to every window, whichever wrote last. */
  publish(key: string, value: string): void;
  /** True for the first caller of `key`, ever. */
  claimOnce(raw: unknown): boolean;
  /**
   * A notice main raised itself, such as a reminder that fired: an inbox entry, a
   * history entry, and her line in every window on screen. When no window is on
   * screen, her line waits instead for the next window that asks (`takeHeld`).
   */
  announce(category: NotificationCategory, title: string, body: string): void;
  /**
   * Main's own write to a shared value (she added a dream in chat): committed and sent to every
   * window, whose store for that key rehydrates.
   */
  update(key: string, value: string): void;
  /** Something main did that her avatar shows in every window and history records, such as a dream completed in chat. */
  raise(event: ActivityEvent): void;
  /** What `announce` held while no window was on screen, once. */
  takeHeld(): ActivityRecord[];
  /** Sends a message from main to every window. */
  broadcast<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void;
}

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const arrayOf = <T,>(v: unknown, ok: (x: unknown) => x is T): T[] => (Array.isArray(v) ? v.filter(ok) : []);
const isString = (x: unknown): x is string => typeof x === 'string';

/** Reads history as zustand persist stored it. A damaged value starts over rather than crash the app. */
export function parseStoredHistory(raw: string | null): HistoryState {
  let parsed: unknown = null;
  try {
    parsed = raw === null ? null : JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const s = asRecord(asRecord(parsed)['state']);
  return {
    entries: arrayOf(s['entries'], (e): e is HistoryState['entries'][number] => {
      const r = asRecord(e);
      return isString(r['id']) && typeof r['at'] === 'number' && isString(r['type']) && isString(r['label']);
    }),
    moduleTime: Object.fromEntries(Object.entries(asRecord(s['moduleTime'])).map(([day, totals]) => [day, Object.fromEntries(Object.entries(asRecord(totals)).filter((t): t is [string, number] => typeof t[1] === 'number'))])),
    daysActive: arrayOf(s['daysActive'], isString),
    modulesVisited: arrayOf(s['modulesVisited'], isString),
    interactions: arrayOf(s['interactions'], isString) as HistoryState['interactions'],
    tasksCompleted: typeof s['tasksCompleted'] === 'number' ? s['tasksCompleted'] : initialHistory.tasksCompleted,
  };
}

const serializeHistory = (history: HistoryState): string => JSON.stringify({ state: history, version: 0 });

export interface HubDeps {
  readonly kv: Kv;
  readonly modules: ModuleNames;
  readonly clock?: () => number;
  readonly newId?: () => string;
}

/** The history window id of what main itself does. Window ids are numbers, so it never collides. */
const MAIN_WINDOW = 'main';

/**
 * The single writer of shared state. Electron-free: `ipc.ts` connects it to real
 * windows, tests connect it to fake ones.
 */
export function createStateHub({ kv, modules, clock = Date.now, newId = randomUUID }: HubDeps): StateHub {
  const peers = new Map<PeerId, Peer>();
  const owned = new Set(MAIN_OWNED_KEYS);
  let revision = 0;
  let persistedHistory = kv.get(HISTORY_KEY);
  let log: ActivityLog = { history: parseStoredHistory(persistedHistory), span: null };
  let presence = initialPresence;
  let recording = true;
  /** She says one line for any number of notices nobody saw; the inbox lists each of them. */
  let held: ActivityRecord[] = [];

  const sendAll = <K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K], except?: PeerId) => {
    for (const peer of peers.values()) if (peer.id !== except) peer.send(channel, payload);
  };

  const commit = (key: string, value: string | null, from?: PeerId) => {
    if (value === null) kv.remove(key);
    else kv.set(key, value);
    revision += 1;
    sendAll(IPC.stateChanged, { revision, key, value }, from);
  };

  /** Main's value for a key, as a page may see it: keys outside the shared ones (main's `shell.*` settings) read as null. */
  const readable = (key: string): string | null => {
    if (!SHARED_KEY.test(key)) return null;
    try {
      return kv.get(key);
    } catch (error) {
      console.error(`[orca] could not read ${key}`, error);
      return null;
    }
  };

  const saveHistory = () => {
    const value = serializeHistory(log.history);
    if (value === persistedHistory) return;
    commit(HISTORY_KEY, value);
    persistedHistory = value;
  };

  const fold = (window: PeerId | typeof MAIN_WINDOW, record: ActivityRecord) => {
    if (!recording) return;
    log = foldActivity(log, record, modules, String(window));
  };

  /** Folds an event of main's own into history and relays it to every window. */
  /** A record of main's own, folded into history and saved. Which windows hear it is the caller's choice. */
  const remember = (event: ActivityEvent, at: number): ActivityRecord => {
    const record: ActivityRecord = { event, at };
    fold(MAIN_WINDOW, record);
    saveHistory();
    return record;
  };

  /** Steps presence and tells every window's avatar when the person comes or goes. */
  const sense = (input: PresenceInput): ActivityEvent | null => {
    const step = stepPresence(presence, input);
    presence = step.presence;
    if (step.person) sendAll(IPC.activityRelay, { event: step.person, at: input.at });
    return step.person;
  };

  return {
    connect(peer) {
      peers.set(peer.id, peer);
      sense({ kind: 'open', window: peer.id, at: clock() });
      const entries = Object.fromEntries(kv.entries().filter(([key]) => SHARED_KEY.test(key)));
      return { revision, entries };
    },

    disconnect(id) {
      if (!peers.delete(id)) return;
      const at = clock();
      sense({ kind: 'close', window: id, at });
      log = closeWindow(log, String(id), at);
      saveHistory();
    },

    write(from, raw) {
      const { key, value } = asRecord(raw);
      if (typeof key !== 'string') return;
      const valid = SHARED_KEY.test(key) && !owned.has(key) && (value === null || (typeof value === 'string' && value.length <= MAX_VALUE_LENGTH));
      let committed = false;
      if (!valid) console.error(`[orca] refused a write to ${JSON.stringify(key.slice(0, 80))}`);
      else {
        try {
          commit(key, value, from);
          committed = true;
        } catch (error) {
          console.error(`[orca] could not store ${key}`, error);
        }
      }
      // Answered either way: the writer's copy never waits forever, and takes main's value back when main did not store the write.
      peers.get(from)?.send(IPC.stateAck, committed ? { key, committed } : { key, committed, value: readable(key) });
    },

    activity(from, raw) {
      const at = clock();
      const event = parseActivityEvent(raw, at, modules);
      if (!event) return;
      if (event.type === 'user.idle') {
        sense({ kind: 'idle', window: from, lastActiveAt: event.lastActiveAt, at });
        fold(from, { event, at });
      } else if (event.type === 'user.active' || event.type === 'session.resumed') {
        // A window only knows it was idle itself; whether the person was away long enough to be "coming back" is decided across windows.
        const person = sense({ kind: 'active', window: from, at });
        fold(from, { event: person?.type === 'session.resumed' ? person : { type: 'user.active' }, at });
      } else {
        fold(from, { event, at });
        if (RELAYED[event.type]) sendAll(IPC.activityRelay, { event, at }, from);
      }
      saveHistory();
    },

    clearHistory() {
      log = clearLog(log, clock());
      saveHistory();
    },

    /** A failed prune is logged and the next check tries again: thrown from a timer, it would be an uncaught error in main. */
    prune() {
      try {
        log = { ...log, history: pruneHistory(log.history, clock()) };
        saveHistory();
      } catch (error) {
        console.error('[orca] old activity could not be deleted', error);
      }
    },

    setRecording(on) {
      if (on === recording) return;
      // Without this, the open span would count the whole pause as time in its module.
      if (!on) log = pauseSpan(log, clock());
      recording = on;
      saveHistory();
    },

    publish(key, value) {
      if (!owned.has(key)) throw new Error(`[orca] ${JSON.stringify(key)} is not a main-owned key`);
      commit(key, value);
    },

    claimOnce(raw) {
      if (!ONCE_KEYS.includes(raw as OnceKey)) return false;
      const key = `shell.once.${raw as OnceKey}`;
      if (kv.get(key) !== null) return false;
      kv.set(key, String(clock()));
      return true;
    },

    announce(category, title, body) {
      const at = clock();
      commit(NOTIFICATIONS_KEY, withInboxEntry(kv.get(NOTIFICATIONS_KEY), { id: newId(), category, title, body, at, read: false }));
      const record = remember({ type: 'notification.received', category }, at);
      // Only a window on screen says it now. A hidden one would say it to nobody, and again once it asked for the held line.
      const onScreen = [...peers.values()].filter((peer) => peer.shown());
      for (const peer of onScreen) peer.send(IPC.activityRelay, record);
      if (onScreen.length === 0) held = [record];
    },

    update: (key, value) => commit(key, value),

    raise: (event) => sendAll(IPC.activityRelay, remember(event, clock())),

    takeHeld() {
      const taken = held;
      held = [];
      return taken;
    },

    broadcast: (channel, payload) => sendAll(channel, payload),
  };
}
