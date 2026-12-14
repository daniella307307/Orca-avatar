import { VOICE_FRAME, type ChatEvent, type ChatSendResult, type OrcaWindow, type VoiceSpeech, type VoiceStatus } from '../../../src/platform/contract';
import type { ModelStore } from './store';
import { initialMachine, isSaying, reduce, type Effect, type Event, type Machine } from './machine';
import { parseFromWorker, type EngineConfig, type ToWorker } from './protocol';

export interface VoiceProcess {
  send(message: ToWorker): void;
  kill(): void;
}

export interface ProcessEvents {
  message(raw: unknown): void;
  exit(): void;
}

export interface VoiceSettings {
  enabled(): boolean;
  setEnabled(enabled: boolean): void;
  rate(): number;
  setRate(rate: number): void;
}

export interface VoiceDeps {
  readonly store: ModelStore;
  readonly spawn: (events: ProcessEvents) => VoiceProcess;
  readonly engine: { readonly kind: 'scripted'; readonly transcripts: readonly string[] } | { readonly kind: 'sherpa'; readonly threads: number };
  readonly chat: { send(text: string, mode: { readonly spoken: true; readonly from: OrcaWindow }): ChatSendResult; stop(): void };
  readonly companion: { speech(speech: VoiceSpeech): void };
  readonly settings: VoiceSettings;
  readonly broadcast: (status: VoiceStatus) => void;
  readonly log?: Pick<Console, 'error' | 'info'>;
}

export interface Voice {
  status(): VoiceStatus;
  /** Reads what is installed and, if voice was left on, starts it. */
  start(): Promise<void>;
  enabled(): boolean;
  setEnabled(enabled: boolean): void;
  download(): Promise<void>;
  cancelDownload(): void;
  listen(from: OrcaWindow): void;
  finish(): void;
  cancel(): void;
  microphoneFailed(): void;
  /** Her page can no longer hold the microphone or play audio. Listening is cancelled and her voice silenced; a chat turn goes on as text. */
  companionAway(): void;
  setRate(raw: unknown): void;
  /** One microphone frame from the companion. Dropped unless she is listening. */
  audio(frame: unknown): void;
  played(utterance: unknown): void;
  /** Every chat event, so she can speak the turn she started. */
  chat(event: ChatEvent): void;
  onChange(listener: () => void): () => void;
  /** Ends the speech process, at quit. */
  stop(): void;
}

const CLOSING_RATE = 24_000;

export function createVoice(deps: VoiceDeps): Voice {
  const { store, settings, log = console } = deps;
  let machine: Machine = initialMachine(settings.rate(), store.resolved() !== null);
  let proc: VoiceProcess | null = null;
  const timers: Partial<Record<'listen' | 'notice', ReturnType<typeof setTimeout>>> = {};
  const listeners = new Set<() => void>();
  const queue: Event[] = [];
  let draining = false;
  let published = '';

  const status = (): VoiceStatus => ({ enabled: machine.phase !== 'off', phase: machine.phase, problem: machine.problem, models: store.models(), rate: machine.rate, saying: isSaying(machine) });

  function publish(): void {
    const now = status();
    const text = JSON.stringify(now);
    if (text === published) return;
    published = text;
    deps.broadcast(now);
    for (const listener of [...listeners]) listener();
  }

  const engineConfig = (): EngineConfig | null => {
    if (deps.engine.kind === 'scripted') return { kind: 'scripted', transcripts: deps.engine.transcripts };
    const models = store.resolved();
    return models && { kind: 'sherpa', threads: deps.engine.threads, ...models };
  };

  function startEngine(): void {
    const config = engineConfig();
    if (!config) return void dispatch({ type: 'engine-failed' });
    const mine: VoiceProcess = deps.spawn({
      message: (raw) => proc === mine && fromProcess(raw),
      exit: () => {
        if (proc !== mine) return;
        proc = null;
        dispatch({ type: 'engine-exit' });
      },
    });
    proc = mine;
    mine.send({ type: 'init', engine: config });
  }

  function fromProcess(raw: unknown): void {
    let message;
    try {
      message = parseFromWorker(raw);
    } catch (error) {
      return void log.error(`[orca] the voice process sent something unreadable: ${error instanceof Error ? error.message : String(error)}`);
    }
    switch (message.type) {
      case 'ready':
        log.info(`[orca] the voice process is ready (sherpa-onnx ${message.sherpa ?? 'not loaded'})`);
        return dispatch({ type: 'engine-ready' });
      case 'speech-start':
      case 'speech-end':
        return dispatch({ type: message.type });
      case 'transcript':
        return dispatch({ type: 'transcript', text: message.text });
      case 'chunk':
        if (machine.phase === 'speaking' && machine.reply.unplayed.includes(message.utterance)) deps.companion.speech({ utterance: message.utterance, samples: message.samples, sampleRate: message.sampleRate, last: message.last });
        return;
      case 'error':
        log.error(`[orca] the voice process reported a ${message.stage} error: ${message.message}`);
        return dispatch(message.stage === 'speak' ? { type: 'speak-failed', utterance: message.utterance } : message.stage === 'init' ? { type: 'engine-failed' } : { type: 'listen-failed' });
    }
  }

  function run(effect: Effect): void {
    switch (effect.type) {
      case 'start-engine':
        return startEngine();
      case 'stop-engine': {
        const stopping = proc;
        proc = null;
        return stopping?.kill();
      }
      case 'engine-listen':
        return proc?.send({ type: 'listen' });
      case 'engine-finish':
        return proc?.send({ type: 'finish' });
      case 'engine-abort':
        return proc?.send({ type: 'abort' });
      case 'engine-silence':
        return proc?.send({ type: 'silence' });
      case 'engine-speak':
        return proc?.send({ type: 'speak', utterance: effect.utterance, text: effect.text, speed: effect.speed });
      case 'close-utterance':
        return deps.companion.speech({ utterance: effect.utterance, samples: new Float32Array(0), sampleRate: CLOSING_RATE, last: true });
      case 'chat-send': {
        const result = deps.chat.send(effect.text, { spoken: true, from: effect.from });
        return dispatch({ type: 'sent', result: result.ok ? 'ok' : result.error });
      }
      case 'chat-stop':
        return deps.chat.stop();
      case 'timer': {
        clearTimeout(timers[effect.name]);
        delete timers[effect.name];
        if (effect.ms === null) return;
        const event: Event = effect.name === 'listen' ? { type: 'heard-nothing' } : { type: 'notice-expired' };
        timers[effect.name] = setTimeout(() => dispatch(event), effect.ms);
      }
    }
  }

  function dispatch(event: Event): void {
    queue.push(event);
    if (draining) return;
    draining = true;
    try {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const step = reduce(machine, next);
        machine = step.machine;
        for (const effect of step.effects) run(effect);
      }
    } finally {
      draining = false;
      publish();
    }
  }

  store.onChange(() => dispatch({ type: 'models', ready: store.resolved() !== null }));

  return {
    status,
    async start() {
      await store.open();
      if (settings.enabled()) dispatch({ type: 'enable' });
    },
    enabled: () => machine.phase !== 'off',
    setEnabled(enabled) {
      settings.setEnabled(enabled);
      dispatch({ type: enabled ? 'enable' : 'disable' });
    },
    async download() {
      dispatch({ type: 'download-started' });
      const outcome = await store.download();
      if (outcome.kind === 'failed') dispatch({ type: 'download-failed' });
    },
    cancelDownload: () => store.cancel(),
    listen: (from) => dispatch({ type: 'listen', from }),
    finish: () => dispatch({ type: 'finish' }),
    cancel: () => dispatch({ type: 'cancel' }),
    microphoneFailed: () => dispatch({ type: 'microphone-failed' }),
    companionAway: () => dispatch({ type: 'companion-away' }),
    setRate(raw) {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
      dispatch({ type: 'rate', rate: raw });
      settings.setRate(machine.rate);
    },
    audio(frame) {
      if ((machine.phase === 'listening' || machine.phase === 'hearing') && frame instanceof Float32Array && frame.length === VOICE_FRAME) proc?.send({ type: 'audio', samples: frame });
    },
    played(utterance) {
      if (typeof utterance === 'number' && Number.isSafeInteger(utterance)) dispatch({ type: 'played', utterance });
    },
    chat(event) {
      switch (event.type) {
        case 'thinking':
          return dispatch({ type: 'chat-thinking' });
        case 'streaming':
          return dispatch({ type: 'chat-streaming', text: event.text });
        case 'action':
          return dispatch({ type: 'chat-action' });
        case 'settled':
          return dispatch({ type: 'chat-settled', problem: event.problem });
        case 'reset':
          return dispatch({ type: 'chat-reset' });
      }
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    stop() {
      for (const handle of Object.values(timers)) clearTimeout(handle);
      store.cancel();
      const stopping = proc;
      proc = null;
      stopping?.kill();
    },
  };
}
