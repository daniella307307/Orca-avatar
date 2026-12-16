import path from 'node:path';
import type { VoiceRole } from '../../../src/platform/contract';

export const FILE_KEYS = {
  silero: ['model'],
  moonshine: ['encoder', 'mergedDecoder', 'tokens'],
  whisper: ['encoder', 'decoder', 'tokens'],
  kokoro: ['model', 'voices', 'tokens', 'lexicon'],
  kitten: ['model', 'voices', 'tokens', 'lexicon'],
  kws: ['encoder', 'decoder', 'joiner', 'tokens', 'keywords'],
} as const;

export type Family = keyof typeof FILE_KEYS;
export type FamilyFiles = { readonly [F in Family]: (typeof FILE_KEYS)[F][number] };

export const ROLE_OF: Readonly<Record<Family, VoiceRole>> = { silero: 'vad', moonshine: 'stt', whisper: 'stt', kokoro: 'tts', kitten: 'tts', kws: 'wake' };

interface Download {
  readonly url: string;
  readonly bytes: number;
  /** Lower-case hex SHA-256. Null when upstream publishes none; such a download is refused. */
  readonly sha256: string | null;
  readonly licence: string;
}

export interface ExtraFile extends Download {
  /** What the file is called in the model's folder. */
  readonly file: string;
}

interface EntryBase extends Download {
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  readonly archive: 'file' | 'tar.bz2';
  readonly companions: readonly ExtraFile[];
  /** The voice a speech model uses, by its number in the model's voices file. */
  readonly speaker?: number;
  /** For a keyword spotter: the text of its keywords file, which the store writes into the model's folder. Never sent to the speech process. */
  readonly keywords?: string;
}

/** One model. `files` are paths inside its folder, relative, and every one must exist once it is installed. */
export type ModelEntry = { readonly [F in Family]: EntryBase & { readonly family: F; readonly files: Readonly<Record<FamilyFiles[F], string>> } }[Family];

export interface Catalog {
  readonly models: readonly ModelEntry[];
  readonly selection: Readonly<Record<Exclude<VoiceRole, 'wake'>, string>> & { readonly wake?: string };
}

export const roleOf = (entry: ModelEntry): VoiceRole => ROLE_OF[entry.family];

/** A model's files as absolute paths: what the speech process is told, because it knows nothing of folders or the catalogue. */
export type ResolvedModel = {
  readonly [F in Family]: { readonly family: F; readonly files: Readonly<Record<FamilyFiles[F], string>>; readonly speaker?: number };
}[Family];

export interface ResolvedModels {
  readonly vad: Extract<ResolvedModel, { readonly family: 'silero' }>;
  readonly stt: Extract<ResolvedModel, { readonly family: 'moonshine' | 'whisper' }>;
  readonly tts: Extract<ResolvedModel, { readonly family: 'kokoro' | 'kitten' }>;
}

export type ResolvedWake = Extract<ResolvedModel, { readonly family: 'kws' }>;

export const resolveModel = (entry: ModelEntry, dir: string): ResolvedModel =>
  ({
    family: entry.family,
    files: Object.fromEntries(Object.entries(entry.files).map(([key, file]) => [key, path.join(dir, file)])),
    ...(entry.speaker === undefined ? {} : { speaker: entry.speaker }),
  }) as ResolvedModel;

export const downloadBytes = (entry: ModelEntry): number => entry.bytes + entry.companions.reduce((sum, c) => sum + c.bytes, 0);

export const sourceHost = (entry: ModelEntry): string => new URL(entry.url).host;

export const licenceOf = (entry: ModelEntry): string => [entry.licence, ...entry.companions.map((c) => `${c.file}: ${c.licence}`)].join('; ');

const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';

const LEXICON_EN_US: ExtraFile = {
  file: 'lexicon-en-us.txt',
  url: `${RELEASES}/tts-models/lexicon-en-us.txt`,
  bytes: 6_305_773,
  sha256: '8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a',
  licence: 'unknown',
};

export const MODELS: readonly ModelEntry[] = [
  {
    id: 'silero-vad',
    family: 'silero',
    name: 'Silero VAD',
    purpose: 'Hears when you start and stop talking',
    url: `${RELEASES}/asr-models/silero_vad.onnx`,
    bytes: 643_854,
    sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
    licence: 'MIT',
    archive: 'file',
    companions: [],
    files: { model: 'silero_vad.onnx' },
  },
  {
    id: 'moonshine-tiny-en',
    family: 'moonshine',
    name: 'Moonshine tiny (English)',
    purpose: 'Turns what you say into text',
    url: `${RELEASES}/asr-models/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27.tar.bz2`,
    bytes: 29_858_559,
    sha256: '9ec31b342d8fa3240c3b81b8f82e1cf7e3ac467c93ca5a999b741d5887164f8d',
    licence: 'MIT',
    archive: 'tar.bz2',
    companions: [],
    files: { encoder: 'encoder_model.ort', mergedDecoder: 'decoder_model_merged.ort', tokens: 'tokens.txt' },
  },
  {
    id: 'moonshine-base-en',
    family: 'moonshine',
    name: 'Moonshine base (English)',
    purpose: 'Turns what you say into text, more accurately and more slowly',
    url: `${RELEASES}/asr-models/sherpa-onnx-moonshine-base-en-quantized-2026-02-27.tar.bz2`,
    bytes: 111_266_225,
    sha256: '43232c1d13013d37317163baec3135bd771a186a4356f28c889bab453bb0e891',
    licence: 'MIT',
    archive: 'tar.bz2',
    companions: [],
    files: { encoder: 'encoder_model.ort', mergedDecoder: 'decoder_model_merged.ort', tokens: 'tokens.txt' },
  },
  {
    id: 'whisper-tiny-en',
    family: 'whisper',
    name: 'Whisper tiny (English)',
    purpose: 'Turns what you say into text',
    url: `${RELEASES}/asr-models/sherpa-onnx-whisper-tiny.en.tar.bz2`,
    bytes: 118_071_777,
    sha256: null,
    licence: 'MIT',
    archive: 'tar.bz2',
    companions: [],
    files: { encoder: 'tiny.en-encoder.int8.onnx', decoder: 'tiny.en-decoder.int8.onnx', tokens: 'tiny.en-tokens.txt' },
  },
  {
    id: 'kokoro-en',
    family: 'kokoro',
    name: 'Kokoro (English voice)',
    purpose: 'Her voice',
    url: `${RELEASES}/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2`,
    bytes: 132_353_410,
    sha256: '72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653',
    licence: 'Apache-2.0',
    archive: 'tar.bz2',
    companions: [],
    files: { model: 'model.int8.onnx', voices: 'voices.bin', tokens: 'tokens.txt', lexicon: 'lexicon-us-en.txt' },
    // af_heart in Kokoro v1.0's speaker list (from upstream's docs, not yet heard here).
    speaker: 3,
  },
  {
    id: 'kitten-nano-en',
    family: 'kitten',
    name: 'Kitten nano (English voice)',
    purpose: 'Her voice, smaller and faster',
    url: `${RELEASES}/tts-models/kitten-nano-en-v0_8-int8.tar.bz2`,
    bytes: 31_220_690,
    sha256: '6fa5be852612ce761094ba74ee6123b4fc4acfefa79bf64dc63acae4a83af2fd',
    licence: 'Apache-2.0',
    archive: 'tar.bz2',
    companions: [LEXICON_EN_US],
    files: { model: 'model.int8.onnx', voices: 'voices.bin', tokens: 'tokens.txt', lexicon: LEXICON_EN_US.file },
    speaker: 0,
  },
  {
    id: 'kws-gigaspeech-en',
    family: 'kws',
    name: 'Hey Orca keyword spotter (English)',
    purpose: 'Hears the phrase "Hey Orca" while she is ready, and nothing else',
    url: `${RELEASES}/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01-mobile.tar.bz2`,
    bytes: 15_667_804,
    sha256: '2e6ac2577310bfa2f4b6b5fab0478b868c9d0b2cb2c51b3e13b50581b588864d',
    licence: 'Apache-2.0',
    archive: 'tar.bz2',
    companions: [],
    files: { encoder: 'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx', decoder: 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx', joiner: 'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx', tokens: 'tokens.txt', keywords: 'orca-keywords.txt' },
    keywords: '▁HE Y ▁OR CA :1.0 #0.25 @HEY_ORCA\n',
  },
];

export const DEFAULT_SELECTION: Catalog['selection'] = { vad: 'silero-vad', stt: 'moonshine-tiny-en', tts: 'kokoro-en', wake: 'kws-gigaspeech-en' };

export const DEFAULT_CATALOG: Catalog = { models: MODELS, selection: DEFAULT_SELECTION };

export interface WakeChoice {
  readonly entry: ModelEntry;
  readonly selectable: boolean;
}

export function selectedWake(catalog: Catalog, { allowUnverified = false }: { allowUnverified?: boolean } = {}): WakeChoice | null {
  const id = catalog.selection.wake;
  if (id === undefined) return null;
  const entry = catalog.models.find((m) => m.id === id);
  if (!entry) throw new Error(`the wake model "${id}" is not in the catalogue`);
  if (roleOf(entry) !== 'wake') throw new Error(`"${entry.id}" is not a keyword spotter`);
  return { entry, selectable: allowUnverified || [entry, ...entry.companions].every((d) => d.sha256 !== null) };
}

/** The model chosen for each role, or an error naming what is wrong with the selection. */
export function selected(catalog: Catalog, { allowUnverified = false }: { allowUnverified?: boolean } = {}): readonly ModelEntry[] {
  return (['vad', 'stt', 'tts'] as const).map((role) => {
    const entry = catalog.models.find((m) => m.id === catalog.selection[role]);
    if (!entry) throw new Error(`the ${role} model "${catalog.selection[role]}" is not in the catalogue`);
    if (roleOf(entry) !== role) throw new Error(`"${entry.id}" does not do ${role}`);
    const unverified = [entry, ...entry.companions].some((d) => d.sha256 === null);
    if (unverified && !allowUnverified) throw new Error(`"${entry.id}" has no published digest, so it cannot be selected until one is measured`);
    return entry;
  });
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || v === '') throw new Error(`${what} must be a non-empty string`);
  return v;
};
const size = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error(`${what} must be a whole number of bytes`);
  return v;
};
const digest = (v: unknown, what: string): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new Error(`${what} must be 64 lower-case hex digits, or null`);
  return v;
};
const web = (v: unknown, what: string): string => {
  const url = text(v, what);
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error(`${what} must be an http(s) address`);
  return url;
};
const inside = (v: unknown, what: string): string => {
  const file = text(v, what);
  if (file.startsWith('/') || file.split('/').includes('..')) throw new Error(`${what} must stay inside the model's folder`);
  return file;
};

export function parseCatalog(raw: unknown): Catalog {
  if (!isRecord(raw) || !Array.isArray(raw['models']) || !isRecord(raw['selection'])) throw new Error('a catalogue has `models` and `selection`');
  const models = raw['models'].map((item: unknown, i): ModelEntry => {
    const at = `models[${i}]`;
    if (!isRecord(item)) throw new Error(`${at} must be an object`);
    const family = item['family'];
    if (typeof family !== 'string' || !Object.hasOwn(FILE_KEYS, family)) throw new Error(`${at}.family is not a known kind of model`);
    const keys = FILE_KEYS[family as Family];
    const given = item['files'];
    if (!isRecord(given) || Object.keys(given).sort().join() !== [...keys].sort().join()) throw new Error(`${at}.files must name exactly ${keys.join(', ')}`);
    const archive = item['archive'];
    if (archive !== 'file' && archive !== 'tar.bz2') throw new Error(`${at}.archive must be "file" or "tar.bz2"`);
    const companions = (Array.isArray(item['companions']) ? item['companions'] : []).map((c: unknown, j): ExtraFile => {
      if (!isRecord(c)) throw new Error(`${at}.companions[${j}] must be an object`);
      return { file: inside(c['file'], `${at}.companions[${j}].file`), url: web(c['url'], `${at}.companions[${j}].url`), bytes: size(c['bytes'], `${at}.companions[${j}].bytes`), sha256: digest(c['sha256'], `${at}.companions[${j}].sha256`), licence: text(c['licence'], `${at}.companions[${j}].licence`) };
    });
    const speaker = item['speaker'];
    const keywords = family === 'kws' ? text(item['keywords'], `${at}.keywords`) : undefined;
    return {
      id: text(item['id'], `${at}.id`),
      family,
      name: text(item['name'], `${at}.name`),
      purpose: text(item['purpose'], `${at}.purpose`),
      url: web(item['url'], `${at}.url`),
      bytes: size(item['bytes'], `${at}.bytes`),
      sha256: digest(item['sha256'], `${at}.sha256`),
      licence: text(item['licence'], `${at}.licence`),
      archive,
      companions,
      files: Object.fromEntries(keys.map((k) => [k, inside(given[k], `${at}.files.${k}`)])),
      ...(typeof speaker === 'number' && Number.isInteger(speaker) ? { speaker } : {}),
      ...(keywords === undefined ? {} : { keywords }),
    } as unknown as ModelEntry;
  });
  const choice = raw['selection'];
  const catalog: Catalog = {
    models,
    selection: { vad: text(choice['vad'], 'selection.vad'), stt: text(choice['stt'], 'selection.stt'), tts: text(choice['tts'], 'selection.tts'), ...(choice['wake'] === undefined ? {} : { wake: text(choice['wake'], 'selection.wake') }) },
  };
  selected(catalog, { allowUnverified: true });
  selectedWake(catalog, { allowUnverified: true });
  return catalog;
}

export interface LoadedCatalog {
  readonly catalog: Catalog;
  readonly allowUnverified: boolean;
}

export function loadCatalog(env: Readonly<Record<string, string | undefined>>, read: (file: string) => string): LoadedCatalog {
  const file = env['ORCA_E2E_VOICE'] === 'scripted' ? env['ORCA_E2E_VOICE_CATALOG'] : undefined;
  if (!file) return { catalog: DEFAULT_CATALOG, allowUnverified: false };
  return { catalog: parseCatalog(JSON.parse(read(file))), allowUnverified: true };
}
