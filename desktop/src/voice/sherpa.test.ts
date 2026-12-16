// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { VOICE_FRAME } from '../../../src/platform/contract';
import type { EngineEvents } from './engine';
import type { EngineConfig } from './protocol';
import { DEFAULT_CATALOG } from './catalog';
import { createSherpaEngine, missingKeywordPieces, spotterConfig, WAKE, type Sherpa } from './sherpa';
import { INTERRUPT_GRACE_FRAMES, INTERRUPT_MIN_FRAMES } from './watch';

class FakeVad {
  readonly calls: string[] = [];
  private held: number[] = [];
  private segments: Float32Array[] = [];
  acceptWaveform(samples: Float32Array) {
    this.held.push(...samples);
  }
  isDetected() {
    return this.held.some((x) => Math.abs(x) > 0.1);
  }
  isEmpty() {
    return this.segments.length === 0;
  }
  front() {
    return { start: 0, samples: this.segments[0]! };
  }
  pop() {
    this.segments.shift();
  }
  clear() {
    this.calls.push('clear');
    this.segments = [];
  }
  reset() {
    this.calls.push('reset');
    this.segments = [];
    this.held = [];
  }
  flush() {
    if (this.isDetected()) this.segments.push(Float32Array.from(this.held));
    this.held = [];
  }
}

class FakeStream {
  heard = false;
  pending = 0;
  acceptWaveform({ samples }: { samples: Float32Array }) {
    this.heard = this.heard || samples[0]! > 0.4;
    this.pending = 1;
  }
}

async function engine({ spotterFails = false } = {}) {
  let spottersMade = 0;
  const spotters: { config: Record<string, unknown>; streams: FakeStream[]; resets: number }[] = [];
  const seen: string[] = [];
  const vads: FakeVad[] = [];
  const decoded: Float32Array[] = [];
  const transcripts: string[] = [];
  const lib = {
    Vad: class extends FakeVad {
      constructor() {
        super();
        vads.push(this);
      }
    },
    OfflineRecognizer: {
      createAsync: async () => ({
        createStream: () => ({ acceptWaveform: ({ samples }: { samples: Float32Array }) => void decoded.push(samples) }),
        decodeAsync: async () => ({ text: 'words from before' }),
      }),
    },
    OfflineTts: { createAsync: async () => ({ sampleRate: 24_000 }) },
    KeywordSpotter: class {
      readonly made = { config: {} as Record<string, unknown>, streams: [] as FakeStream[], resets: 0 };
      constructor(config: Record<string, unknown>) {
        spottersMade++;
        if (spotterFails) throw new Error('token not in tokens.txt');
        this.made.config = config;
        spotters.push(this.made);
      }
      createStream() {
        const stream = new FakeStream();
        this.made.streams.push(stream);
        return stream;
      }
      isReady(stream: FakeStream) {
        return stream.pending > 0;
      }
      decode(stream: FakeStream) {
        stream.pending--;
      }
      getResult(stream: FakeStream) {
        return { keyword: stream.heard ? 'HEY_ORCA' : '' };
      }
      reset() {
        this.made.resets++;
      }
    },
  } as unknown as Sherpa;
  const events: EngineEvents = {
    speechStart: () => void seen.push('start'),
    speechEnd: () => void seen.push('end'),
    transcript: (text) => void transcripts.push(text),
    chunk: () => undefined,
    listenFailed: () => undefined,
    speakFailed: () => undefined,
    bargeIn: () => void seen.push('barge-in'),
    wakeHeard: () => void seen.push('wake-heard'),
    watchFailed: (m) => void seen.push(`watch-failed:${m}`),
  };
  const files = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, `/models/${k}`]));
  const config = {
    kind: 'sherpa',
    threads: 1,
    vad: { family: 'silero', files: files('model') },
    stt: { family: 'moonshine', files: files('encoder', 'mergedDecoder', 'tokens') },
    tts: { family: 'kokoro', files: files('model', 'voices', 'tokens', 'lexicon') },
  } as Extract<EngineConfig, { kind: 'sherpa' }>;
  const speech = await createSherpaEngine(config, events, lib);
  return { speech, vad: vads[0]!, decoded, transcripts, seen, spotters, spottersMade: () => spottersMade };
}

const loud = () => new Float32Array(VOICE_FRAME).fill(0.5);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the speech detector between listening sessions', () => {
  it('starts each session from nothing: words begun in the last one are not sent with the next', async () => {
    const { speech, decoded, transcripts } = await engine();
    speech.listen(false);
    speech.accept(loud());
    speech.accept(loud());
    speech.listen(false);
    speech.finish();
    await settle();
    expect(decoded).toEqual([]);
    expect(transcripts).toEqual(['']);
  });

  it('forgets what it held as soon as a session is cancelled', async () => {
    const { speech, vad } = await engine();
    speech.listen(false);
    speech.accept(loud());
    const before = vad.calls.length;
    speech.abort();
    expect(vad.calls.slice(before)).toEqual(['reset']);
  });
});

const quiet = () => new Float32Array(VOICE_FRAME);
const KEYWORDS = DEFAULT_CATALOG.models.find((m) => m.family === 'kws')!.keywords!;
const TOKENS = ['<blk> 0', '<sos/eos> 1', '▁HE 2', 'Y 3', '▁OR 4', 'CA 5', '▁THE 6'].join('\n');
const made: string[] = [];
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
function wakeModel(tokens: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'orca-kws-'));
  made.push(dir);
  writeFileSync(path.join(dir, 'tokens.txt'), tokens);
  writeFileSync(path.join(dir, 'keywords.txt'), KEYWORDS);
  return { model: { family: 'kws', files: { encoder: '/m/enc', decoder: '/m/dec', joiner: '/m/join', tokens: path.join(dir, 'tokens.txt'), keywords: path.join(dir, 'keywords.txt') } }, threads: 2 } as never;
}
const wakeConfig = wakeModel(TOKENS);

describe('the speech detector while she talks', () => {
  it('reports an interruption only after the grace and the minimum length of speech, and starts no transcript', async () => {
    const { speech, seen, decoded, transcripts } = await engine();
    speech.watch('interrupt', null);
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES - 1; i++) speech.accept(loud());
    expect(seen).toEqual([]);
    speech.accept(loud());
    expect(seen).toEqual(['barge-in']);
    speech.accept(loud());
    expect(seen).toEqual(['barge-in']);
    await settle();
    expect(decoded).toEqual([]);
    expect(transcripts).toEqual([]);
  });

  it('keeps the interrupting words for the listen that follows, when the watch is then switched off', async () => {
    const { speech, vad } = await engine();
    speech.watch('interrupt', null);
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES; i++) speech.accept(loud());
    speech.listen(true);
    const before = vad.calls.length;
    speech.watch(null, null);
    expect(vad.calls.slice(before)).toEqual([]);
  });

  it('is not tripped by speech that stops, and clears the segments the detector finishes so they do not pile up', async () => {
    const { speech, seen, vad } = await engine();
    speech.watch('interrupt', null);
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES; i++) speech.accept(loud());
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < INTERRUPT_MIN_FRAMES - 1; i++) speech.accept(loud());
      vad.reset();
      speech.accept(quiet());
    }
    expect(seen).toEqual([]);
  });

  it('carries the frames that interrupted her into the next session, and only that session', async () => {
    const { speech, seen, vad } = await engine();
    speech.watch('interrupt', null);
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES; i++) speech.accept(loud());
    seen.length = 0;
    speech.listen(true);
    expect(seen).toEqual(['start']);
    const resets = vad.calls.filter((c) => c === 'reset').length;
    speech.listen(true);
    expect(seen).toEqual(['start']);
    expect(vad.calls.filter((c) => c === 'reset').length).toBe(resets + 1);
  });

  it('drops the frames it held when a listen that does not carry follows', async () => {
    const { speech, seen } = await engine();
    speech.watch('interrupt', null);
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES; i++) speech.accept(loud());
    seen.length = 0;
    speech.listen(false);
    speech.listen(true);
    expect(seen).toEqual([]);
  });
});

describe('the keyword pieces', () => {
  it('names each piece of the keywords line that tokens.txt does not hold, and ignores the score, threshold and name', () => {
    expect(missingKeywordPieces(KEYWORDS, TOKENS)).toEqual([]);
    expect(missingKeywordPieces(KEYWORDS, TOKENS.replace('Y 3\n', '').replace('CA 5\n', ''))).toEqual(['Y', 'CA']);
    expect(missingKeywordPieces('▁HE Y :2.0 #0.3 @HEY\n\n▁HE Y\n', '▁HE 1')).toEqual(['Y']);
  });
});

describe('the keyword spotter', () => {
  it('is built from the model’s paths and the upstream settings, once, and fed only while it is the watch', async () => {
    const { speech, spotters, seen } = await engine();
    speech.accept(loud());
    speech.watch('wake-word', wakeConfig);
    speech.accept(quiet());
    speech.watch(null, null);
    speech.watch('wake-word', wakeConfig);
    expect(spotters).toHaveLength(1);
    expect(spotters[0]!.config).toMatchObject({
      keywordsFile: expect.stringMatching(/keywords\.txt$/),
      keywordsScore: WAKE.score,
      keywordsThreshold: WAKE.threshold,
      modelConfig: { transducer: { encoder: '/m/enc', decoder: '/m/dec', joiner: '/m/join' }, tokens: expect.stringMatching(/tokens\.txt$/), numThreads: 2 },
    });
    expect(spotterConfig(wakeConfig)).toEqual(spotters[0]!.config);
    expect(spotters[0]!.streams).toHaveLength(2);
    expect(seen).toEqual([]);
  });

  it('reports the phrase once, and stops watching', async () => {
    const { speech, seen } = await engine();
    speech.watch('wake-word', wakeConfig);
    speech.accept(quiet());
    speech.accept(quiet());
    expect(seen).toEqual([]);
    speech.accept(loud());
    speech.accept(loud());
    expect(seen).toEqual(['wake-heard']);
  });

  it('never starts a transcript or reports speech while it watches', async () => {
    const { speech, seen, decoded, transcripts } = await engine();
    speech.watch('wake-word', wakeConfig);
    for (let i = 0; i < 30; i++) speech.accept(quiet());
    await settle();
    expect(seen).toEqual([]);
    expect(decoded).toEqual([]);
    expect(transcripts).toEqual([]);
  });

  it('says so, and watches for nothing, when the spotter cannot be built', async () => {
    const { speech, seen } = await engine({ spotterFails: true });
    speech.watch('wake-word', wakeConfig);
    expect(seen).toEqual(['watch-failed:token not in tokens.txt']);
    speech.accept(loud());
    expect(seen).toHaveLength(1);
  });

  it('fails the watch with a plain line, and never loads the spotter, when a keyword piece is missing from tokens.txt', async () => {
    const { speech, seen, spottersMade } = await engine();
    speech.watch('wake-word', wakeModel(TOKENS.replace('▁OR 4\n', '')));
    expect(seen).toEqual(['watch-failed:the keyword model\'s tokens.txt has no "▁OR", so it cannot spot "Hey Orca"']);
    expect(spottersMade()).toBe(0);
    speech.accept(loud());
    expect(seen).toHaveLength(1);
  });

  it('fails the watch, without loading the spotter, when tokens.txt is not there', async () => {
    const { speech, seen, spottersMade } = await engine();
    speech.watch('wake-word', { model: { family: 'kws', files: { encoder: '/m/enc', decoder: '/m/dec', joiner: '/m/join', tokens: '/nowhere/tokens.txt', keywords: '/nowhere/keywords.txt' } }, threads: 1 } as never);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^watch-failed:ENOENT/);
    expect(spottersMade()).toBe(0);
  });

  it('refuses a wake-word watch that came without its model', async () => {
    const { speech, seen } = await engine();
    speech.watch('wake-word', null);
    expect(seen).toEqual(['watch-failed:the wake word needs its model']);
  });
});
