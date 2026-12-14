import { PROBLEM_LINES } from '../../../src/companion/chat/model';
import { VOICE_RATE, type ChatProblem, type ChatSendError, type OrcaWindow, type VoicePhase, type VoiceProblem } from '../../../src/platform/contract';
import { advance, FRESH, nextRound, type Cursor } from './sentences';
import { cleanTranscript } from './transcript';

export const LISTEN_TIMEOUT_MS = 8_000;
export const NOTICE_MS = 4_000;

export interface Reply {
  readonly turn: 'running' | 'settled';
  readonly cursor: Cursor;
  readonly text: string;
  readonly unplayed: readonly number[];
  /** Her voice has begun. It stays up between sentences, so she does not flicker back to waiting. */
  readonly saying: boolean;
}

interface Core {
  readonly problem: VoiceProblem | null;
  readonly rate: number;
  readonly modelsReady: boolean;
  readonly chatBusy: boolean;
  readonly nextUtterance: number;
}

type Session = Core & { readonly phase: 'listening' | 'hearing' | 'transcribing'; readonly from: OrcaWindow };

export type Machine = (Core & { readonly phase: Exclude<VoicePhase, 'speaking' | Session['phase']> }) | Session | (Core & { readonly phase: 'speaking'; readonly reply: Reply });

/** Whether her voice is on its way out: from the first sentence sent to the engine until the reply ends. */
export const isSaying = (m: Machine): boolean => m.phase === 'speaking' && m.reply.saying;

export const initialMachine = (rate: number, modelsReady: boolean): Machine => ({ phase: 'off', problem: null, rate, modelsReady, chatBusy: false, nextUtterance: 0 });

export type Event =
  | { readonly type: 'enable' }
  | { readonly type: 'disable' }
  | { readonly type: 'listen'; readonly from: OrcaWindow }
  | { readonly type: 'finish' }
  | { readonly type: 'cancel' }
  | { readonly type: 'rate'; readonly rate: number }
  | { readonly type: 'microphone-failed' }
  | { readonly type: 'companion-away' }
  | { readonly type: 'download-started' }
  | { readonly type: 'download-failed' }
  | { readonly type: 'models'; readonly ready: boolean }
  | { readonly type: 'engine-ready' }
  | { readonly type: 'engine-failed' }
  | { readonly type: 'engine-exit' }
  | { readonly type: 'speech-start' }
  | { readonly type: 'speech-end' }
  | { readonly type: 'transcript'; readonly text: string }
  | { readonly type: 'listen-failed' }
  | { readonly type: 'speak-failed'; readonly utterance: number }
  | { readonly type: 'chat-thinking' }
  | { readonly type: 'chat-streaming'; readonly text: string }
  | { readonly type: 'chat-action' }
  | { readonly type: 'chat-settled'; readonly problem: ChatProblem | null }
  | { readonly type: 'chat-reset' }
  | { readonly type: 'sent'; readonly result: 'ok' | ChatSendError }
  | { readonly type: 'played'; readonly utterance: number }
  | { readonly type: 'heard-nothing' }
  | { readonly type: 'notice-expired' };

export type Effect =
  | { readonly type: 'start-engine' }
  | { readonly type: 'stop-engine' }
  | { readonly type: 'engine-listen' }
  | { readonly type: 'engine-finish' }
  | { readonly type: 'engine-abort' }
  | { readonly type: 'engine-silence' }
  | { readonly type: 'engine-speak'; readonly utterance: number; readonly text: string; readonly speed: number }
  | { readonly type: 'close-utterance'; readonly utterance: number }
  | { readonly type: 'chat-send'; readonly text: string; readonly from: OrcaWindow }
  | { readonly type: 'chat-stop' }
  /** Starts a timer, replacing one of the same name; `ms: null` cancels it. */
  | { readonly type: 'timer'; readonly name: 'listen' | 'notice'; readonly ms: number | null };

export interface Step {
  readonly machine: Machine;
  readonly effects: readonly Effect[];
}

const core = (m: Machine): Core => ({ problem: m.problem, rate: m.rate, modelsReady: m.modelsReady, chatBusy: m.chatBusy, nextUtterance: m.nextUtterance });

const to = (m: Machine, phase: Exclude<VoicePhase, 'speaking' | Session['phase']>, problem: VoiceProblem | null = m.problem): Machine => ({ ...core(m), phase, problem });

const PASSING: ReadonlySet<VoiceProblem | null> = new Set(['not-heard', 'busy', 'engine', 'too-long']);
const clearsItself = (problem: VoiceProblem | null): boolean => PASSING.has(problem);

const REFUSED: Readonly<Record<ChatSendError, VoiceProblem>> = { busy: 'busy', empty: 'not-heard', 'too-long': 'too-long' };

const clampRate = (rate: number): number => (Number.isFinite(rate) ? Math.min(VOICE_RATE.max, Math.max(VOICE_RATE.min, rate)) : VOICE_RATE.normal);

const ready = (m: Machine, problem: VoiceProblem | null = null, effects: readonly Effect[] = []): Step => ({
  machine: to(m, 'ready', problem),
  effects: [...effects, ...(clearsItself(problem) ? [{ type: 'timer' as const, name: 'notice' as const, ms: NOTICE_MS }] : [])],
});

const failed = (m: Machine, problem: VoiceProblem, effects: readonly Effect[] = []): Step => ({
  machine: to(m, 'failed', problem),
  effects: [...effects, { type: 'timer', name: 'listen', ms: null }],
});

const starting = (m: Machine): Step => ({ machine: to(m, 'starting'), effects: [{ type: 'start-engine' }] });

const silence = (m: Machine): readonly Effect[] => (m.phase === 'speaking' ? [{ type: 'engine-silence' }] : []);

const hush = (m: Machine): readonly Effect[] => [...silence(m), ...(m.phase === 'speaking' && m.reply.turn === 'running' ? [{ type: 'chat-stop' as const }] : [])];

const listening = (m: Machine, from: OrcaWindow): Step => ({
  machine: { ...core(m), phase: 'listening', problem: null, from },
  effects: [...hush(m), ...(m.chatBusy && m.phase !== 'speaking' ? [{ type: 'chat-stop' as const }] : []), { type: 'engine-listen' }, { type: 'timer', name: 'listen', ms: LISTEN_TIMEOUT_MS }],
});

function speak(m: Machine & { readonly phase: 'speaking' }, sentences: readonly string[], reply: Reply): Step {
  const effects: Effect[] = sentences.map((text, i) => ({ type: 'engine-speak', utterance: m.nextUtterance + i, text, speed: m.rate }));
  const unplayed = [...reply.unplayed, ...effects.map((e) => (e.type === 'engine-speak' ? e.utterance : -1))];
  return { machine: { ...m, nextUtterance: m.nextUtterance + sentences.length, reply: { ...reply, unplayed, saying: reply.saying || sentences.length > 0 } }, effects };
}

function finished(step: Step): Step {
  const m = step.machine;
  return m.phase === 'speaking' && m.reply.turn === 'settled' && m.reply.unplayed.length === 0 ? { machine: to(m, 'ready'), effects: step.effects } : step;
}

function sendTranscript(m: Session, raw: string): Step {
  const text = cleanTranscript(raw);
  if (text === null) return ready(m, 'not-heard');
  return { machine: { ...core(m), problem: null, phase: 'speaking', reply: { turn: 'running', cursor: FRESH, text: '', unplayed: [], saying: false } }, effects: [{ type: 'chat-send', text, from: m.from }] };
}

const TURN_EVENTS: ReadonlySet<Event['type']> = new Set(['chat-streaming', 'chat-action', 'chat-settled']);

const speaking = (m: Machine, e: Event): Step | undefined => {
  if (m.phase !== 'speaking') return undefined;
  const { reply } = m;
  const fromALaterTurn = reply.turn === 'settled' && TURN_EVENTS.has(e.type);
  if (fromALaterTurn) return undefined;
  switch (e.type) {
    case 'chat-streaming': {
      const next = advance(e.text, reply.cursor);
      return finished(speak(m, next.sentences, { ...reply, text: e.text, cursor: next.cursor }));
    }
    case 'chat-action': {
      const rest = advance(reply.text, reply.cursor, { final: true });
      return finished(speak(m, rest.sentences, { ...reply, text: '', cursor: nextRound(rest.cursor) }));
    }
    case 'chat-settled': {
      if (e.problem === 'stopped') return ready(m, null, silence(m));
      const rest = e.problem === null || e.problem === 'cut-short' ? advance(reply.text, reply.cursor, { final: true }) : { sentences: [], cursor: reply.cursor };
      const line = e.problem !== null && !rest.cursor.started && reply.unplayed.length === 0 ? PROBLEM_LINES[e.problem].said : null;
      return finished(speak(m, line ? [line] : rest.sentences, { ...reply, turn: 'settled', text: '', cursor: rest.cursor }));
    }
    case 'chat-reset':
    case 'companion-away':
      return ready(m, null, silence(m));
    case 'played':
      return reply.unplayed.includes(e.utterance) ? finished({ machine: { ...m, reply: { ...reply, unplayed: reply.unplayed.filter((u) => u !== e.utterance) } }, effects: [] }) : undefined;
    case 'speak-failed':
      return reply.unplayed.includes(e.utterance) ? { machine: m, effects: [{ type: 'close-utterance', utterance: e.utterance }] } : undefined;
    case 'sent':
      return e.result === 'ok' ? undefined : ready(m, REFUSED[e.result]);
    case 'listen':
      return listening(m, e.from);
    case 'cancel':
      return ready(m, null, hush(m));
    default:
      return undefined;
  }
};

const TABLE: Readonly<Record<VoicePhase, (m: Machine, e: Event) => Step | undefined>> = {
  off: (m, e) => (e.type === 'enable' ? (m.modelsReady ? starting(m) : { machine: to(m, 'needs-models'), effects: [] }) : undefined),

  'needs-models': (m, e) => (e.type === 'models' && e.ready ? starting(m) : undefined),

  starting: (m, e) => {
    switch (e.type) {
      case 'engine-ready':
        return { machine: to(m, 'ready'), effects: [] };
      case 'engine-failed':
        return failed(m, 'models', [{ type: 'stop-engine' }]);
      default:
        return undefined;
    }
  },

  ready: (m, e) => (e.type === 'listen' ? listening(m, e.from) : undefined),

  listening: (m, e) => {
    if (m.phase !== 'listening') return undefined;
    switch (e.type) {
      case 'speech-start':
        return { machine: { ...m, phase: 'hearing' }, effects: [{ type: 'timer', name: 'listen', ms: null }] };
      case 'heard-nothing':
        return ready(m, 'not-heard', [{ type: 'engine-abort' }]);
      case 'transcript':
        return sendTranscript(m, e.text);
      case 'finish':
        return { machine: { ...m, phase: 'transcribing' }, effects: [{ type: 'timer', name: 'listen', ms: null }, { type: 'engine-finish' }] };
      case 'cancel':
      case 'companion-away':
        return ready(m, null, [{ type: 'timer', name: 'listen', ms: null }, { type: 'engine-abort' }]);
      case 'microphone-failed':
        return ready(m, 'microphone', [{ type: 'timer', name: 'listen', ms: null }, { type: 'engine-abort' }]);
      default:
        return undefined;
    }
  },

  hearing: (m, e) => {
    if (m.phase !== 'hearing') return undefined;
    switch (e.type) {
      case 'speech-end':
        return { machine: { ...m, phase: 'transcribing' }, effects: [] };
      case 'transcript':
        return sendTranscript(m, e.text);
      case 'finish':
        return { machine: { ...m, phase: 'transcribing' }, effects: [{ type: 'engine-finish' }] };
      case 'cancel':
      case 'companion-away':
        return ready(m, null, [{ type: 'engine-abort' }]);
      case 'microphone-failed':
        return ready(m, 'microphone', [{ type: 'engine-abort' }]);
      default:
        return undefined;
    }
  },

  transcribing: (m, e) => {
    if (m.phase !== 'transcribing') return undefined;
    switch (e.type) {
      case 'transcript':
        return sendTranscript(m, e.text);
      case 'listen-failed':
        return ready(m, 'engine');
      case 'cancel':
      case 'companion-away':
        return ready(m, null, [{ type: 'engine-abort' }]);
      default:
        return undefined;
    }
  },

  speaking,

  failed: (m, e) => (e.type === 'enable' ? (m.modelsReady ? starting(m) : { machine: to(m, 'needs-models'), effects: [] }) : undefined),
};

const off = (m: Machine): Step => ({
  machine: to(m, 'off', null),
  effects: [...silence(m), { type: 'timer', name: 'listen', ms: null }, { type: 'timer', name: 'notice', ms: null }, { type: 'stop-engine' }],
});

const ENGINE_UP: ReadonlySet<VoicePhase> = new Set(['starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking']);

const COMMANDS: ReadonlySet<Event['type']> = new Set(['enable', 'disable', 'listen', 'cancel', 'download-started']);

export function reduce(before: Machine, event: Event): Step {
  let m = before;
  switch (event.type) {
    case 'rate':
      return { machine: { ...m, rate: clampRate(event.rate) }, effects: [] };
    case 'models':
      m = { ...m, modelsReady: event.ready };
      break;
    case 'chat-thinking':
      return { machine: { ...m, chatBusy: true }, effects: [] };
    case 'chat-settled':
      m = { ...m, chatBusy: false };
      break;
    case 'download-failed':
      return { machine: { ...m, problem: m.phase === 'off' || m.phase === 'needs-models' ? 'download' : m.problem }, effects: [] };
    case 'notice-expired':
      return { machine: clearsItself(m.problem) ? { ...m, problem: null } : m, effects: [] };
  }
  if (COMMANDS.has(event.type) && m.problem !== null) m = { ...m, problem: null };
  if (event.type === 'disable') return m.phase === 'off' ? { machine: m, effects: [] } : off(m);
  if (event.type === 'engine-exit') return ENGINE_UP.has(m.phase) ? failed(m, 'process', silence(m)) : { machine: m, effects: [] };
  return TABLE[m.phase](m, event) ?? { machine: m, effects: [] };
}
