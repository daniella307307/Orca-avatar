import { VOICE_FRAME } from '../../../src/platform/contract';
import { FILE_KEYS, type Family, type ResolvedModel, type ResolvedModels, type ResolvedWake } from './catalog';

type Resolved<F extends Family> = Extract<ResolvedModel, { readonly family: F }>;

/**
 * What the speech engine is built from. The process is told only paths and numbers: it never sees the
 * catalogue, the store or a URL, so nothing it is handed can make it fetch anything.
 */
export type EngineConfig =
  | { readonly kind: 'scripted'; readonly transcripts: readonly string[] }
  | ({ readonly kind: 'sherpa'; readonly threads: number } & ResolvedModels);

/** The keyword spotter's files and thread count, as paths and a number. The keywords are in a file, never in the message. */
export interface WakeConfig {
  readonly model: ResolvedWake;
  readonly threads: number;
}

export type WatchUse = 'interrupt' | 'wake-word';

export type ToWorker =
  | { readonly type: 'init'; readonly engine: EngineConfig }
  /** A new listening session: forget any earlier audio. `carry` starts it with the frames that interrupted her, and only then. */
  | { readonly type: 'listen'; readonly carry: boolean }
  /** Frames now go to a detector and nowhere else, or (null) to nothing. `wake` is required for the wake word. */
  | { readonly type: 'watch'; readonly use: WatchUse | null; readonly wake: WakeConfig | null }
  | { readonly type: 'audio'; readonly samples: Float32Array }
  /** Stop listening and transcribe what was heard now. */
  | { readonly type: 'finish' }
  /** Stop listening and throw away what was heard. */
  | { readonly type: 'abort' }
  | { readonly type: 'speak'; readonly utterance: number; readonly text: string; readonly speed: number }
  /** Stop speaking and drop every sentence still waiting. */
  | { readonly type: 'silence' };

export type FromWorker =
  /** `sherpa` is the addon's version when it loaded, null when it did not (a scripted run does not need it). */
  | { readonly type: 'ready'; readonly sherpa: string | null }
  | { readonly type: 'speech-start' }
  | { readonly type: 'speech-end' }
  /** Speech lasted long enough while she talked. The watch is over; the frames are held for the `listen` that carries them. */
  | { readonly type: 'barge-in' }
  | { readonly type: 'wake-heard' }
  /** The words heard, one per listening session; empty when nothing was heard. */
  | { readonly type: 'transcript'; readonly text: string }
  | { readonly type: 'chunk'; readonly utterance: number; readonly samples: Float32Array; readonly sampleRate: number; readonly last: boolean }
  | { readonly type: 'error'; readonly stage: 'init' | 'listen' | 'watch'; readonly message: string }
  | { readonly type: 'error'; readonly stage: 'speak'; readonly utterance: number; readonly message: string };

export class ProtocolError extends Error {}

export class RefusedSpeech extends ProtocolError {
  constructor(
    message: string,
    readonly utterance: number,
  ) {
    super(message);
  }
}

const fail = (what: string): never => {
  throw new ProtocolError(what);
};
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const integer = (v: unknown, what: string, min: number, max: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fail(`${what} must be a whole number from ${min} to ${max}`));
const real = (v: unknown, what: string, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fail(`${what} must be a number from ${min} to ${max}`));
const string = (v: unknown, what: string, max: number): string => (typeof v === 'string' && v.length <= max ? v : fail(`${what} must be text of at most ${max} characters`));
const samples = (v: unknown, what: string, max: number): Float32Array => (v instanceof Float32Array && v.length <= max ? v : fail(`${what} must be a Float32Array of at most ${max} samples`));

export const TEXT_MAX = 4_000;

function model<F extends Family>(raw: unknown, what: string, families: readonly F[]): Resolved<F> {
  if (!isRecord(raw)) return fail(`${what} must be an object`);
  const family = families.find((f) => f === raw['family']);
  if (!family) return fail(`${what}.family must be ${families.join(' or ')}`);
  const keys: readonly string[] = FILE_KEYS[family];
  const files = raw['files'];
  if (!isRecord(files) || Object.keys(files).sort().join() !== [...keys].sort().join()) return fail(`${what}.files must name exactly ${keys.join(', ')}`);
  for (const key of keys) {
    const file = string(files[key], `${what}.files.${key}`, 4_096);
    if (!file.startsWith('/')) fail(`${what}.files.${key} must be an absolute path`);
  }
  const speaker = raw['speaker'];
  return { family, files, ...(speaker === undefined ? {} : { speaker: integer(speaker, `${what}.speaker`, 0, 10_000) }) } as unknown as Resolved<F>;
}

function wakeConfig(raw: unknown): WakeConfig {
  if (!isRecord(raw)) return fail('wake must be an object');
  return { model: model(raw['model'], 'wake.model', ['kws']), threads: integer(raw['threads'], 'threads', 1, 16) };
}

function engineConfig(raw: unknown): EngineConfig {
  if (!isRecord(raw)) return fail('engine must be an object');
  if (raw['kind'] === 'scripted') {
    const list = raw['transcripts'];
    if (!Array.isArray(list) || list.length === 0 || list.length > 100) return fail('transcripts must be a list of one to 100 texts');
    return { kind: 'scripted', transcripts: list.map((t: unknown) => string(t, 'a transcript', TEXT_MAX)) };
  }
  if (raw['kind'] !== 'sherpa') return fail('engine.kind must be scripted or sherpa');
  return {
    kind: 'sherpa',
    threads: integer(raw['threads'], 'threads', 1, 16),
    vad: model(raw['vad'], 'vad', ['silero']),
    stt: model(raw['stt'], 'stt', ['moonshine', 'whisper']),
    tts: model(raw['tts'], 'tts', ['kokoro', 'kitten']),
  };
}

export function parseToWorker(raw: unknown): ToWorker {
  if (!isRecord(raw)) return fail('a message must be an object');
  switch (raw['type']) {
    case 'init':
      return { type: 'init', engine: engineConfig(raw['engine']) };
    case 'audio': {
      const frame = samples(raw['samples'], 'samples', VOICE_FRAME);
      return frame.length === VOICE_FRAME ? { type: 'audio', samples: frame } : fail(`a frame is ${VOICE_FRAME} samples`);
    }
    case 'speak': {
      const utterance = integer(raw['utterance'], 'utterance', 0, Number.MAX_SAFE_INTEGER);
      try {
        return { type: 'speak', utterance, text: string(raw['text'], 'text', TEXT_MAX) || fail('text must not be empty'), speed: real(raw['speed'], 'speed', 0.25, 4) };
      } catch (error) {
        throw new RefusedSpeech(error instanceof Error ? error.message : String(error), utterance);
      }
    }
    case 'listen':
      return { type: 'listen', carry: raw['carry'] === true };
    case 'watch': {
      const use = raw['use'];
      if (use === null) return { type: 'watch', use: null, wake: null };
      if (use === 'interrupt') return { type: 'watch', use, wake: null };
      if (use === 'wake-word') return { type: 'watch', use, wake: wakeConfig(raw['wake']) };
      return fail('use must be interrupt, wake-word or null');
    }
    case 'finish':
    case 'abort':
    case 'silence':
      return { type: raw['type'] };
    default:
      return fail('unknown message type');
  }
}

const CHUNK_MAX = 48_000 * 60;

export function parseFromWorker(raw: unknown): FromWorker {
  if (!isRecord(raw)) return fail('a message must be an object');
  switch (raw['type']) {
    case 'ready': {
      const version = raw['sherpa'];
      return { type: 'ready', sherpa: version === null ? null : string(version, 'sherpa', 64) };
    }
    case 'speech-start':
    case 'speech-end':
    case 'barge-in':
    case 'wake-heard':
      return { type: raw['type'] };
    case 'transcript':
      return { type: 'transcript', text: string(raw['text'], 'text', 20_000) };
    case 'chunk': {
      if (typeof raw['last'] !== 'boolean') return fail('last must be true or false');
      return {
        type: 'chunk',
        utterance: integer(raw['utterance'], 'utterance', 0, Number.MAX_SAFE_INTEGER),
        samples: samples(raw['samples'], 'samples', CHUNK_MAX),
        sampleRate: integer(raw['sampleRate'], 'sampleRate', 8_000, 96_000),
        last: raw['last'],
      };
    }
    case 'error': {
      const message = string(raw['message'], 'message', 2_000);
      if (raw['stage'] === 'init' || raw['stage'] === 'listen' || raw['stage'] === 'watch') return { type: 'error', stage: raw['stage'], message };
      if (raw['stage'] === 'speak') return { type: 'error', stage: 'speak', utterance: integer(raw['utterance'], 'utterance', 0, Number.MAX_SAFE_INTEGER), message };
      return fail('stage must be init, listen, watch or speak');
    }
    default:
      return fail('unknown message type');
  }
}
