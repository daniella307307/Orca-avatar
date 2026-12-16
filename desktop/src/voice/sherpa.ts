import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { VOICE_FRAME, VOICE_SAMPLE_RATE } from '../../../src/platform/contract';
import type { EngineEvents, SpeechEngine } from './engine';
import type { EngineConfig, WakeConfig, WatchUse } from './protocol';
import { createInterruptWatch } from './watch';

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
interface SherpaSpotter {
  createStream(): SherpaStream;
  isReady(stream: SherpaStream): boolean;
  decode(stream: SherpaStream): void;
  getResult(stream: SherpaStream): { readonly keyword: string };
  reset(stream: SherpaStream): void;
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
  readonly KeywordSpotter: new (config: object) => SherpaSpotter;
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

/** Thresholds from the upstream examples, unmeasured here (ADR 0011). */
export const WAKE = { score: 1.0, threshold: 0.25, activePaths: 4, trailingBlanks: 1 } as const;

export function spotterConfig({ model, threads }: WakeConfig): object {
  const { files } = model;
  return {
    featConfig: { sampleRate: VOICE_SAMPLE_RATE, featureDim: 80 },
    modelConfig: { transducer: { encoder: files.encoder, decoder: files.decoder, joiner: files.joiner }, tokens: files.tokens, numThreads: threads, provider: 'cpu', debug: 0 },
    maxActivePaths: WAKE.activePaths,
    numTrailingBlanks: WAKE.trailingBlanks,
    keywordsScore: WAKE.score,
    keywordsThreshold: WAKE.threshold,
    keywordsFile: files.keywords,
  };
}

export function missingKeywordPieces(keywords: string, tokens: string): readonly string[] {
  const known = new Set(tokens.split('\n').map((line) => line.trim().split(/\s+/)[0]));
  const asked = keywords.split('\n').flatMap((line) => line.trim().split(/\s+/).filter((word) => word !== '' && !/^[:#@]/.test(word)));
  return [...new Set(asked.filter((piece) => !known.has(piece)))];
}

function checkKeywords({ files }: WakeConfig['model']): void {
  const missing = missingKeywordPieces(readFileSync(files.keywords, 'utf8'), readFileSync(files.tokens, 'utf8'));
  if (missing.length > 0) throw new Error(`the keyword model's tokens.txt has no ${missing.map((p) => `"${p}"`).join(', ')}, so it cannot spot "Hey Orca"`);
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
  let watching: WatchUse | null = null;
  let spotter: { readonly key: string; readonly handle: SherpaSpotter } | null = null;
  let heard: SherpaStream | null = null;
  const interrupt = createInterruptWatch();
  let carried: readonly Float32Array[] = [];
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

  function stopWatching(): void {
    watching = null;
    heard = null;
    interrupt.clear();
  }

  function watched(frame: Float32Array): void {
    if (watching === 'interrupt') {
      const fired = interrupt.push(frame, (f) => {
        vad.acceptWaveform(f);
        if (!vad.isEmpty()) vad.clear();
        return vad.isDetected();
      });
      if (!fired) return;
      carried = interrupt.lastFrames();
      stopWatching();
      return events.bargeIn();
    }
    if (!spotter || !heard) return;
    heard.acceptWaveform({ samples: frame, sampleRate: VOICE_SAMPLE_RATE });
    while (spotter.handle.isReady(heard)) spotter.handle.decode(heard);
    if (spotter.handle.getResult(heard).keyword === '') return;
    stopWatching();
    events.wakeHeard();
  }

  function watch(use: WatchUse | null, wake: WakeConfig | null): void {
    if (use === null && watching === null && listening) return;
    stopWatching();
    vad.reset();
    carried = [];
    if (use === null) return;
    if (use === 'interrupt') {
      watching = use;
      return;
    }
    try {
      const key = wake ? wake.model.files.encoder : '';
      if (!wake) throw new Error('the wake word needs its model');
      if (spotter?.key !== key) {
        checkKeywords(wake.model);
        spotter = { key, handle: new lib.KeywordSpotter(spotterConfig(wake)) };
      }
      heard = spotter.handle.createStream();
      watching = use;
    } catch (error) {
      events.watchFailed(message(error));
    }
  }

  const engine: SpeechEngine = {
    listen(carry) {
      const frames = carry ? carried : [];
      stopWatching();
      carried = [];
      listenRun++;
      vad.reset();
      listening = true;
      speaking = false;
      for (const frame of frames) engine.accept(frame);
    },
    watch,
    accept(frame) {
      if (!listening) return watching === null ? undefined : watched(frame);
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
      carried = [];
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
  return engine;
}
