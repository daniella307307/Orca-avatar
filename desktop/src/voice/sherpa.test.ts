// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VOICE_FRAME } from '../../../src/platform/contract';
import type { EngineEvents } from './engine';
import type { EngineConfig } from './protocol';
import { createSherpaEngine, type Sherpa } from './sherpa';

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

async function engine() {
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
  } as unknown as Sherpa;
  const events: EngineEvents = {
    speechStart: () => undefined,
    speechEnd: () => undefined,
    transcript: (text) => void transcripts.push(text),
    chunk: () => undefined,
    listenFailed: () => undefined,
    speakFailed: () => undefined,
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
  return { speech, vad: vads[0]!, decoded, transcripts };
}

const loud = () => new Float32Array(VOICE_FRAME).fill(0.5);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the speech detector between listening sessions', () => {
  it('starts each session from nothing: words begun in the last one are not sent with the next', async () => {
    const { speech, decoded, transcripts } = await engine();
    speech.listen();
    speech.accept(loud());
    speech.accept(loud());
    speech.listen();
    speech.finish();
    await settle();
    expect(decoded).toEqual([]);
    expect(transcripts).toEqual(['']);
  });

  it('forgets what it held as soon as a session is cancelled', async () => {
    const { speech, vad } = await engine();
    speech.listen();
    speech.accept(loud());
    const before = vad.calls.length;
    speech.abort();
    expect(vad.calls.slice(before)).toEqual(['reset']);
  });
});
