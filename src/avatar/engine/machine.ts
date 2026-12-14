import type { ActivityRecord } from '../../activity/events';
import { intentFor } from './mapping';
import {
  CONVERSATION_TIMEOUT_MS,
  ONE_SHOT_MS,
  PRIORITY,
  SUSTAIN_TIMEOUT_MS,
  type AvatarState,
  type ConversationMode,
  type OneShotState,
  type SustainedState,
} from './states';

export interface Performance {
  readonly state: OneShotState;
  readonly token: number;
  readonly startedAt: number;
  readonly until: number;
}

export interface EndedPerformance {
  readonly state: OneShotState;
  readonly token: number;
  readonly reason: 'finished' | 'interrupted';
}

export interface MachineState {
  readonly performing: Performance | null;
  /** At most one waiting performance: the most important, newest on ties. */
  readonly queued: OneShotState | null;
  /** Start time of each live sustained activity. */
  readonly sustained: Readonly<Partial<Record<Exclude<SustainedState, 'thinking'>, number>>>;
  readonly pendingRequests: Readonly<Record<string, number>>;
  readonly recent: Readonly<Record<string, number>>;
  readonly seq: number;
  /** The user is away. Sustained activity is kept, but shown as idle until they return. */
  readonly resting: boolean;
  /** How she is taking part in a conversation. Not activity: it is never recorded or relayed. */
  readonly conversation: { readonly mode: ConversationMode; readonly since: number } | null;
  /** Performance that ended during the last step, for completion callbacks. */
  readonly ended: EndedPerformance | null;
}

export type MachineInput =
  | { type: 'activity'; record: ActivityRecord }
  | { type: 'conversation'; mode: ConversationMode | null; at: number }
  | { type: 'finished'; token: number; at: number }
  | { type: 'tick'; at: number };

export const DEDUPE_WINDOW_MS = 1200;

export const initialMachine: MachineState = {
  performing: null,
  queued: null,
  sustained: {},
  pendingRequests: {},
  recent: {},
  seq: 0,
  resting: false,
  conversation: null,
  ended: null,
};

export function currentState(m: MachineState): AvatarState {
  if (m.performing) return m.performing.state;
  // Talking with her means you are here, so it beats resting.
  if (m.conversation) return m.conversation.mode;
  if (m.resting) return 'idle';
  if (Object.keys(m.pendingRequests).length > 0) return 'thinking';
  if (m.sustained.working !== undefined) return 'working';
  if (m.sustained.reading !== undefined) return 'reading';
  return 'idle';
}

function start(m: MachineState, state: OneShotState, at: number): MachineState {
  const token = m.seq + 1;
  return { ...m, seq: token, performing: { state, token, startedAt: at, until: at + ONE_SHOT_MS[state] } };
}

function finish(m: MachineState, at: number): MachineState {
  if (!m.performing) return m;
  const ended: EndedPerformance = { state: m.performing.state, token: m.performing.token, reason: 'finished' };
  const next = { ...m, performing: null, queued: null, ended };
  return m.queued ? start(next, m.queued, at) : next;
}

function perform(m: MachineState, state: OneShotState, at: number): MachineState {
  const active = m.performing;
  if (!active) return start(m, state, at);
  if (PRIORITY[state] > PRIORITY[active.state]) {
    const ended: EndedPerformance = { state: active.state, token: active.token, reason: 'interrupted' };
    return start({ ...m, ended }, state, at);
  }
  if (active.state === state) return m;
  const keepQueued = m.queued !== null && PRIORITY[m.queued] > PRIORITY[state];
  return keepQueued ? m : { ...m, queued: state };
}

function keepFresh<T extends Record<string, number>>(record: T, isFresh: (key: string, t: number) => boolean): T {
  const entries = Object.entries(record);
  const kept = entries.filter(([k, t]) => isFresh(k, t));
  return kept.length === entries.length ? record : (Object.fromEntries(kept) as T);
}

function expire(m: MachineState, at: number): MachineState {
  const sustained = keepFresh(m.sustained as Record<string, number>, (s, since) => at - since < SUSTAIN_TIMEOUT_MS[s as SustainedState]);
  const pendingRequests = keepFresh(m.pendingRequests, (_, since) => at - since < SUSTAIN_TIMEOUT_MS.thinking);
  const recent = keepFresh(m.recent, (_, t) => at - t < DEDUPE_WINDOW_MS);
  const conversation = m.conversation && at - m.conversation.since >= CONVERSATION_TIMEOUT_MS[m.conversation.mode] ? null : m.conversation;
  if (sustained === m.sustained && pendingRequests === m.pendingRequests && recent === m.recent && conversation === m.conversation) return m;
  return { ...m, sustained, pendingRequests, recent, conversation };
}

/** Pure transition function. Every avatar behaviour is decided here. */
export function step(prev: MachineState, input: MachineInput): MachineState {
  const m: MachineState = prev.ended ? { ...prev, ended: null } : prev;

  if (input.type === 'finished') {
    return m.performing?.token === input.token ? finish(m, input.at) : m;
  }

  if (input.type === 'conversation') {
    if (input.mode === null) return m.conversation === null ? m : { ...m, conversation: null };
    return m.conversation?.mode === input.mode ? m : { ...m, conversation: { mode: input.mode, since: input.at } };
  }

  if (input.type === 'tick') {
    const expired = expire(m, input.at);
    return expired.performing && input.at >= expired.performing.until ? finish(expired, input.at) : expired;
  }

  const { event, at } = input.record;
  const intent = intentFor(event);
  if (!intent) return m;

  switch (intent.kind) {
    case 'perform': {
      const last = m.recent[intent.dedupeKey];
      if (last !== undefined && at - last < DEDUPE_WINDOW_MS) return m;
      return perform({ ...m, resting: false, recent: { ...m.recent, [intent.dedupeKey]: at } }, intent.state, at);
    }
    case 'sustain': {
      if ((m.sustained[intent.state] !== undefined) === intent.on) return m;
      const { [intent.state]: _, ...rest } = m.sustained;
      return { ...m, sustained: intent.on ? { ...rest, [intent.state]: m.sustained[intent.state] ?? at } : rest };
    }
    case 'request': {
      if ((m.pendingRequests[intent.requestId] !== undefined) === intent.pending) return m;
      const { [intent.requestId]: _, ...rest } = m.pendingRequests;
      return { ...m, pendingRequests: intent.pending ? { ...rest, [intent.requestId]: at } : rest };
    }
    case 'rest':
      return m.resting && m.queued === null ? m : { ...m, resting: true, queued: null };
    case 'wake':
      return m.resting ? { ...m, resting: false } : m;
  }
}
