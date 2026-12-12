import { createRequire } from 'node:module';
import { VOICE_FRAME, VOICE_SAMPLE_RATE } from '../../../src/platform/contract';
import type { EngineEvents, SpeechEngine } from './engine';
import type { EngineConfig } from './protocol';

// Hand-written from the typedefs in sherpa-onnx-node 2.0.3 (`types.js`), which ships no declarations. Only
// what this file calls is here, so a change in the addon's API shows up as a failure at the first real run.
interface SherpaVad {
  acceptWaveform(samples: Float32Array): void;
  isEmpty(): boolean;
  isDetected(): boolean;
  front(enableExternalBuffer?: boolean): { readonly start: number; readonly samples: Float32Array };
  pop(): void;
  clear(): void;
  /** Unlike `clear`, which empties only the finished segments, this also drops the samples held and the speech begun. */
  reset(): void;
  flush(): void;
}
interface SherpaStream {
  acceptWaveform(wave: { readonly samples: Float32Array; readonly sampleRate: number }): void;
}
interface SherpaRecognizer {
  createStream(): SherpaStream;
  decodeAsync(stream: SherpaStream): Promise<{ readonly text: string }>;
}
interface SherpaTts {
  readonly sampleRate: number;
  generateAsync(request: {
    readonly text: string;
    readonly sid: number;
    readonly speed: number;
    readonly enableExternalBuffer: boolean;
    readonly generationConfig: object;
    readonly onProgress: (chunk: { readonly samples: Float32Array; readonly progress: number }) => number | boolean | void;
  }): Promise<{ readonly samples: Float32Array; readonly sampleRate: number }>;
}
export interface Sherpa {
  readonly version: string;
  readWave(file: string): { readonly samples: Float32Array; readonly sampleRate: number };
  readonly Vad: new (config: object, bufferSizeInSeconds: number) => SherpaVad;
  readonly OfflineRecognizer: { createAsync(config: object): Promise<SherpaRecognizer> };
  readonly OfflineTts: { createAsync(config: object): Promise<SherpaTts> };
  readonly GenerationConfig: new (options: { readonly sid: number; readonly speed: number; readonly silenceScale: number }) => object;
}

const require = createRequire(import.meta.url);
let loaded: Sherpa | undefined;
export const loadSherpa = (): Sherpa => (loaded ??= require('sherpa-onnx-node') as Sherpa);

/** The addon's version, or null when it cannot be loaded here. */
export function sherpaVersion(): string | null {
  try {
    return loadSherpa().version;
  } catch {
    return null;
  }
}

const VAD = { threshold: 0.5, minSpeechSeconds: 0.25, minSilenceSeconds: 0.7, maxSpeechSeconds: 30, bufferSeconds: 35 } as const;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function vadConfig({ vad }: Pick<Extract<EngineConfig, { kind: 'sherpa' }>, 'vad'>): object {
  return {
    sileroVad: {
      model: vad.files.model,
      threshold: VAD.threshold,
      minSpeechDuration: VAD.minSpeechSeconds,
      minSilenceDuration: VAD.minSilenceSeconds,
      maxSpeechDuration: VAD.maxSpeechSeconds,
      windowSize: VOICE_FRAME,
    },
    sampleRate: VOICE_SAMPLE_RATE,
    numThreads: 1,
    provider: 'cpu',
    debug: false,
  };
}

export const VAD_BUFFER_SECONDS = VAD.bufferSeconds;

export function recognizerConfig({ stt, threads }: Pick<Extract<EngineConfig, { kind: 'sherpa' }>, 'stt' | 'threads'>): object {
  const model = stt.family === 'moonshine' ? { moonshine: { encoder: stt.files.encoder, mergedDecoder: stt.files.mergedDecoder } } : { whisper: { encoder: stt.files.encoder, decoder: stt.files.decoder, language: 'en', task: 'transcribe' } };
  return { featConfig: { sampleRate: VOICE_SAMPLE_RATE, featureDim: 80 }, modelConfig: { ...model, tokens: stt.files.tokens, numThreads: threads, provider: 'cpu', debug: 0 } };
}

export function ttsConfig({ tts, threads }: Pick<Extract<EngineConfig, { kind: 'sherpa' }>, 'tts' | 'threads'>): object {
  const files = { model: tts.files.model, voices: tts.files.voices, tokens: tts.files.tokens, lexicon: tts.files.lexicon };
  return { model: { [tts.family]: files, debug: false, numThreads: threads, provider: 'cpu' }, maxNumSentences: 1 };
}

export async function createSherpaEngine(config: Extract<EngineConfig, { kind: 'sherpa' }>, events: EngineEvents, lib: Sherpa = loadSherpa()): Promise<SpeechEngine> {
  const vad = new lib.Vad(vadConfig(config), VAD_BUFFER_SECONDS);
  const recognizer = await lib.OfflineRecognizer.createAsync(recognizerConfig(config));
  const tts = await lib.OfflineTts.createAsync(ttsConfig(config));
  const speaker = config.tts.speaker ?? 0;

  let listening = false;
  let speaking = false;
  let listenRun = 0;
  let speechRun = 0;
  let queue: Promise<void> = Promise.resolve();

  function transcribe(): void {
    // `false`: Electron's V8 memory cage refuses the external buffers the addon would otherwise hand back.
    const segment = vad.front(false);
    vad.pop();
    vad.clear();
    listening = false;
    events.speechEnd();
    const mine = listenRun;
    void (async () => {
      try {
        const stream = recognizer.createStream();
        stream.acceptWaveform({ samples: segment.samples, sampleRate: VOICE_SAMPLE_RATE });
        const result = await recognizer.decodeAsync(stream);
        if (mine === listenRun) events.transcript(result.text.trim());
      } catch (error) {
        if (mine === listenRun) events.listenFailed(message(error));
      }
    })();
  }

  return {
    listen() {
      listenRun++;
      vad.reset();
      listening = true;
      speaking = false;
    },
    accept(frame) {
      if (!listening) return;
      vad.acceptWaveform(frame);
      if (!speaking && vad.isDetected()) {
        speaking = true;
        events.speechStart();
      }
      if (!vad.isEmpty()) transcribe();
    },
    finish() {
      if (!listening) return;
      vad.flush();
      if (!vad.isEmpty()) return transcribe();
      listening = false;
      events.transcript('');
    },
    abort() {
      listenRun++;
      vad.reset();
      listening = false;
      speaking = false;
    },
    speak(utterance, text, speed) {
      const mine = speechRun;
      queue = queue.then(async () => {
        if (mine !== speechRun) return;
        try {
          await tts.generateAsync({
            text,
            sid: speaker,
            speed,
            enableExternalBuffer: false,
            generationConfig: new lib.GenerationConfig({ sid: speaker, speed, silenceScale: 0.2 }),
            // Returning 0 stops the generation.
            onProgress: ({ samples }) => {
              if (mine !== speechRun) return 0;
              events.chunk({ utterance, samples: samples.slice(), sampleRate: tts.sampleRate, last: false });
              return 1;
            },
          });
        } catch (error) {
          if (mine === speechRun) events.speakFailed(utterance, message(error));
          return;
        }
        if (mine === speechRun) events.chunk({ utterance, samples: new Float32Array(0), sampleRate: tts.sampleRate, last: true });
      });
    },
    silence() {
      speechRun++;
    },
  };
}
