import { createSpeechEngine, sherpaVersion, type EngineEvents, type SpeechEngine } from './engine';
import { parseToWorker, RefusedSpeech, type EngineConfig, type FromWorker } from './protocol';

export interface WorkerDeps {
  readonly post: (message: FromWorker) => void;
  readonly create?: (config: EngineConfig, events: EngineEvents) => Promise<SpeechEngine>;
  readonly log?: Pick<Console, 'error' | 'info'>;
}

export interface Worker {
  receive(raw: unknown): Promise<void>;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createWorker({ post, create = createSpeechEngine, log = console }: WorkerDeps): Worker {
  let engine: SpeechEngine | null = null;
  let starting = false;

  const events: EngineEvents = {
    speechStart: () => post({ type: 'speech-start' }),
    speechEnd: () => post({ type: 'speech-end' }),
    transcript: (text) => post({ type: 'transcript', text }),
    chunk: (chunk) => post({ type: 'chunk', ...chunk }),
    listenFailed: (text) => post({ type: 'error', stage: 'listen', message: text }),
    speakFailed: (utterance, text) => post({ type: 'error', stage: 'speak', utterance, message: text }),
    bargeIn: () => post({ type: 'barge-in' }),
    wakeHeard: () => post({ type: 'wake-heard' }),
    watchFailed: (text) => post({ type: 'error', stage: 'watch', message: text }),
  };

  async function start(config: EngineConfig): Promise<void> {
    if (engine || starting) return void log.error('[voice] init sent twice; ignored');
    starting = true;
    try {
      engine = await create(config, events);
    } catch (error) {
      post({ type: 'error', stage: 'init', message: message(error) });
      return;
    } finally {
      starting = false;
    }
    const sherpa = sherpaVersion();
    log.info(`[voice] sherpa-onnx ${sherpa ?? 'not loaded'}; engine ${config.kind}`);
    post({ type: 'ready', sherpa });
  }

  return {
    async receive(raw) {
      let command;
      try {
        command = parseToWorker(raw);
      } catch (error) {
        log.error(`[voice] dropped a message: ${message(error)}`);
        if (error instanceof RefusedSpeech) post({ type: 'error', stage: 'speak', utterance: error.utterance, message: message(error) });
        return;
      }
      if (command.type === 'init') return start(command.engine);
      if (!engine) return;
      switch (command.type) {
        case 'listen':
          return engine.listen(command.carry);
        case 'watch':
          return engine.watch(command.use, command.wake);
        case 'audio':
          return engine.accept(command.samples);
        case 'finish':
          return engine.finish();
        case 'abort':
          return engine.abort();
        case 'speak':
          return engine.speak(command.utterance, command.text, command.speed);
        case 'silence':
          return engine.silence();
      }
    },
  };
}

/** Electron gives a utility process a `parentPort`; a test or a plain import has none, and nothing starts. */
const parent = (process as { parentPort?: { postMessage(message: unknown): void; on(event: 'message', listener: (event: { readonly data: unknown }) => void): void } }).parentPort;
if (parent) {
  const worker = createWorker({ post: (m) => parent.postMessage(m) });
  parent.on('message', (event) => void worker.receive(event.data));
}
