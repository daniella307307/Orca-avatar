import { PROBLEM_LINES } from '../../../src/companion/chat/model';
import { VOICE_RATE, type ChatProblem, type ChatSendError, type ListenCause, type MicrophoneUse, type OrcaWindow, type VoicePhase, type VoiceProblem, type WakeFailure } from '../../../src/platform/contract';
import { advance, FRESH, nextRound, type Cursor } from './sentences';
import { cleanTranscript } from './transcript';

export const LISTEN_TIMEOUT_MS = 8_000;
export const NOTICE_MS = 4_000;
export const TEST_MS = 4_000;

export interface Reply {
  readonly turn: 'running' | 'settled';
  readonly cursor: Cursor;
  readonly text: string;
  readonly unplayed: readonly number[];
  /** Her voice has begun. It stays up between sentences, so she does not flicker back to waiting. */
  readonly saying: boolean;
  /** Her page could not open the microphone for this reply, so nothing listens for an interruption. */
  readonly deaf: boolean;
}

interface Core {
  readonly problem: VoiceProblem | null;
  readonly rate: number;
  readonly modelsReady: boolean;
  readonly chatBusy: boolean;
  readonly nextUtterance: number;
  readonly interrupt: boolean;
  readonly wake: boolean;
  readonly wakePaused: boolean;
  readonly contextPaused: boolean;
  /** The keyword spotter is installed and can be selected. */
  readonly wakeModel: boolean;
  readonly wakeFailed: WakeFailure | null;
  /** Her window is shown, so her page can hold the microphone. */
  readonly shown: boolean;
  /** A microphone test is running. Only ever true in `ready`: every transition out clears it. */
  readonly testing: boolean;
}

type Session = Core & { readonly phase: 'listening' | 'hearing' | 'transcribing'; readonly from: OrcaWindow; readonly by: ListenCause };

export type Machine = (Core & { readonly phase: Exclude<VoicePhase, 'speaking' | Session['phase']> }) | Session | (Core & { readonly phase: 'speaking'; readonly reply: Reply });

/** Whether her voice is on its way out: from the first sentence sent to the engine until the reply ends. */
export const isSaying = (m: Machine): boolean => m.phase === 'speaking' && m.reply.saying;

export interface Switches {
  readonly interrupt: boolean;
  readonly wake: boolean;
  readonly wakePaused: boolean;
  readonly wakeModel: boolean;
  readonly shown: boolean;
  readonly contextPaused: boolean;
}

const NO_SWITCHES: Switches = { interrupt: false, wake: false, wakePaused: false, wakeModel: false, shown: true, contextPaused: false };

export const initialMachine = (rate: number, modelsReady: boolean, switches: Switches = NO_SWITCHES): Machine => ({
  phase: 'off',
  problem: null,
  rate,
  modelsReady,
  chatBusy: false,
  nextUtterance: 0,
  ...switches,
  wakeFailed: null,
  testing: false,
});

export type WatchedUse = Extract<MicrophoneUse, 'interrupt' | 'wake-word'>;

/** What the microphone is for, from the state alone. Her page holds it open exactly when this is not `none`. */
export function microphoneUse(m: Machine): MicrophoneUse {
  switch (m.phase) {
    case 'listening':
    case 'hearing':
      return 'utterance';
    case 'speaking':
      return m.interrupt && m.reply.saying && !m.reply.deaf ? 'interrupt' : 'none';
    case 'ready':
      if (m.testing) return 'test';
      return m.wake && m.wakeModel && m.shown && !m.chatBusy && !m.wakePaused && !m.contextPaused && m.wakeFailed === null ? 'wake-word' : 'none';
    default:
      return 'none';
  }
}

export const listenCause = (m: Machine): ListenCause | null => (m.phase === 'listening' || m.phase === 'hearing' ? m.by : null);

const watching = (m: Machine): WatchedUse | null => {
  const use = microphoneUse(m);
  return use === 'interrupt' || use === 'wake-word' ? use : null;
};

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
  | { readonly type: 'notice-expired' }
  | { readonly type: 'set-interrupt'; readonly on: boolean }
  | { readonly type: 'set-wake'; readonly on: boolean }
  | { readonly type: 'wake-paused'; readonly paused: boolean }
  | { readonly type: 'context-paused'; readonly paused: boolean }
  | { readonly type: 'wake-model'; readonly ready: boolean }
  | { readonly type: 'window'; readonly shown: boolean }
  | { readonly type: 'test' }
  | { readonly type: 'test-end' }
  | { readonly type: 'barge-in' }
  | { readonly type: 'wake-heard' }
  | { readonly type: 'watch-failed' };

export type Effect =
  | { readonly type: 'start-engine' }
  | { readonly type: 'stop-engine' }
  | { readonly type: 'engine-listen'; readonly carry: boolean }
  /** What frames are for now. The controller adds the spotter's files for the wake word. */
  | { readonly type: 'engine-watch'; readonly use: WatchedUse | null }
  | { readonly type: 'engine-finish' }
  | { readonly type: 'engine-abort' }
  | { readonly type: 'engine-silence' }
  | { readonly type: 'engine-speak'; readonly utterance: number; readonly text: string; readonly speed: number }
  | { readonly type: 'close-utterance'; readonly utterance: number }
  | { readonly type: 'chat-send'; readonly text: string; readonly from: OrcaWindow }
  | { readonly type: 'chat-stop' }
  /** Starts a timer, replacing one of the same name; `ms: null` cancels it. */
  | { readonly type: 'timer'; readonly name: 'listen' | 'notice' | 'test'; readonly ms: number | null };

export interface Step {
  readonly machine: Machine;
  readonly effects: readonly Effect[];
}

const core = (m: Machine): Core => ({
  problem: m.problem,
  rate: m.rate,
  modelsReady: m.modelsReady,
  chatBusy: m.chatBusy,
  nextUtterance: m.nextUtterance,
  interrupt: m.interrupt,
  wake: m.wake,
  wakePaused: m.wakePaused,
  contextPaused: m.contextPaused,
  wakeModel: m.wakeModel,
  wakeFailed: m.wakeFailed,
  shown: m.shown,
  testing: false,
});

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

const endTest = (m: Machine): readonly Effect[] => (m.testing ? [{ type: 'timer', name: 'test', ms: null }] : []);

const listening = (m: Machine, from: OrcaWindow, by: ListenCause): Step => ({
  machine: { ...core(m), phase: 'listening', problem: null, from, by },
  effects: [...endTest(m), ...hush(m), ...(m.chatBusy && m.phase !== 'speaking' ? [{ type: 'chat-stop' as const }] : []), { type: 'engine-listen', carry: by === 'interrupt' }, { type: 'timer', name: 'listen', ms: LISTEN_TIMEOUT_MS }],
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
  return { machine: { ...core(m), problem: null, phase: 'speaking', reply: { turn: 'running', cursor: FRESH, text: '', unplayed: [], saying: false, deaf: false } }, effects: [{ type: 'chat-send', text, from: m.from }] };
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
      return listening(m, e.from, 'press');
    case 'barge-in':
      return microphoneUse(m) === 'interrupt' ? listening(m, 'companion', 'interrupt') : undefined;
    case 'microphone-failed':
      return reply.deaf ? undefined : { machine: { ...m, reply: { ...reply, deaf: true } }, effects: [] };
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

  ready: (m, e) => {
    switch (e.type) {
      case 'listen':
        return listening(m, e.from, 'press');
      case 'wake-heard':
        return microphoneUse(m) === 'wake-word' ? listening(m, 'companion', 'wake-word') : undefined;
      case 'test':
        return m.shown ? { machine: { ...m, problem: null, testing: true }, effects: [{ type: 'timer', name: 'test', ms: TEST_MS }] } : undefined;
      case 'test-end':
      case 'companion-away':
        return m.testing ? { machine: { ...m, testing: false }, effects: endTest(m) } : undefined;
      case 'microphone-failed':
        if (m.testing) return ready(m, 'microphone', endTest(m));
        return microphoneUse(m) === 'wake-word' ? { machine: { ...m, wakeFailed: 'microphone' }, effects: [] } : undefined;
      case 'watch-failed':
        return microphoneUse(m) === 'wake-word' ? { machine: { ...m, wakeFailed: 'spotter' }, effects: [] } : undefined;
      default:
        return undefined;
    }
  },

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
  machine: { ...to(m, 'off', null), wakeFailed: null },
  effects: [...silence(m), { type: 'timer', name: 'listen', ms: null }, { type: 'timer', name: 'notice', ms: null }, { type: 'timer', name: 'test', ms: null }, { type: 'stop-engine' }],
});

function endWakeListen(m: Machine): Step {
  const stopped = !m.wake || m.wakePaused || m.contextPaused;
  const wakeListen = (m.phase === 'listening' || m.phase === 'hearing' || m.phase === 'transcribing') && m.by === 'wake-word';
  return stopped && wakeListen ? ready(m, null, [{ type: 'timer', name: 'listen', ms: null }, { type: 'engine-abort' }]) : { machine: m, effects: [] };
}

const ENGINE_UP: ReadonlySet<VoicePhase> = new Set(['starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking']);

const CLEARS_PROBLEM: ReadonlySet<Event['type']> = new Set(['enable', 'disable', 'listen', 'cancel', 'download-started']);

/**
 * The one place a watch starts or stops: whenever what frames are for moves between the two watching uses. An open
 * microphone drops a `microphone` problem, so no note says it could not open beside a banner saying it is open.
 */
export function reduce(before: Machine, event: Event): Step {
  const step = transition(before, event);
  const machine = step.machine.problem === 'microphone' && microphoneUse(step.machine) !== 'none' ? { ...step.machine, problem: null } : step.machine;
  const now = watching(machine);
  return { machine, effects: now === watching(before) ? step.effects : [...step.effects, { type: 'engine-watch', use: now }] };
}

function transition(before: Machine, event: Event): Step {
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
    case 'set-interrupt':
      return { machine: { ...m, interrupt: event.on }, effects: [] };
    case 'set-wake':
      return endWakeListen({ ...m, wake: event.on, wakeFailed: null });
    case 'wake-paused':
      return endWakeListen({ ...m, wakePaused: event.paused });
    case 'context-paused':
      return endWakeListen({ ...m, contextPaused: event.paused });
    case 'wake-model':
      return { machine: { ...m, wakeModel: event.ready, wakeFailed: null }, effects: [] };
    case 'window':
      return { machine: { ...m, shown: event.shown, testing: m.testing && event.shown }, effects: event.shown ? [] : endTest(m) };
  }
  if (CLEARS_PROBLEM.has(event.type) && m.problem !== null) m = { ...m, problem: null };
  if (event.type === 'disable') return m.phase === 'off' ? { machine: m, effects: [] } : off(m);
  if (event.type === 'engine-exit') return ENGINE_UP.has(m.phase) ? failed(m, 'process', silence(m)) : { machine: m, effects: [] };
  return TABLE[m.phase](m, event) ?? { machine: m, effects: [] };
}
