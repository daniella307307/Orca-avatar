import { describe, expect, it, vi } from 'vitest';
import { createPlayback } from './playback';

class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connected: unknown = null;
  connect(to: unknown) {
    this.connected = to;
  }
  disconnect() {
    this.connected = null;
  }
  start(at: number) {
    this.startedAt = at;
  }
  stop() {
    this.stopped = true;
  }
  end() {
    this.onended?.();
  }
}

function rig() {
  const sources: FakeSource[] = [];
  const analyser = { fftSize: 0, connect: vi.fn() };
  const context = {
    currentTime: 10,
    state: 'running',
    destination: { name: 'destination' },
    resume: vi.fn(),
    createAnalyser: () => analyser,
    createBuffer: (_channels: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      const s = new FakeSource();
      sources.push(s);
      return s;
    },
  };
  const createContext = vi.fn(() => context as unknown as AudioContext);
  const played: number[] = [];
  const playback = createPlayback({ createContext, played: (u) => void played.push(u) });
  const chunk = (utterance: number, seconds: number, last = false) => ({ utterance, samples: new Float32Array(Math.round(seconds * 24_000)), sampleRate: 24_000, last });
  return { playback, context, sources, analyser, played, createContext, chunk };
}

describe('playing her voice', () => {
  it('opens no audio output until there is something to play', () => {
    const r = rig();
    expect(r.createContext).not.toHaveBeenCalled();
    r.playback.drop();
    expect(r.createContext).not.toHaveBeenCalled();
  });

  it('schedules chunks back to back on the audio clock, with no gap, a little after now', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(1, 0.1));
    r.playback.enqueue(r.chunk(1, 0.2));
    r.playback.enqueue(r.chunk(1, 0.1, true));
    const starts = r.sources.map((s) => s.startedAt!);
    expect(starts[0]).toBeCloseTo(10.05, 5);
    expect(starts[1]).toBeCloseTo(10.15, 5);
    expect(starts[2]).toBeCloseTo(10.35, 5);
  });

  it('continues from the end of one sentence into the next without a gap', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(1, 0.5, true));
    r.playback.enqueue(r.chunk(2, 0.5, true));
    expect(r.sources[1]!.startedAt).toBeCloseTo(10.55, 5);
  });

  it('starts again from now when the queue ran dry before the next chunk came', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(1, 0.1));
    r.context.currentTime = 20;
    r.playback.enqueue(r.chunk(1, 0.1, true));
    expect(r.sources[1]!.startedAt).toBeCloseTo(20.05, 5);
  });

  it('reports a sentence played once its last chunk has finished sounding, and not before', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(4, 0.1));
    r.playback.enqueue(r.chunk(4, 0.1));
    r.playback.enqueue({ utterance: 4, samples: new Float32Array(0), sampleRate: 24_000, last: true });
    r.sources[0]!.end();
    expect(r.played).toEqual([]);
    r.sources[1]!.end();
    expect(r.played).toEqual([4]);
  });

  it('reports a sentence whose closing chunk comes after all its sound has finished', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(4, 0.1));
    r.sources[0]!.end();
    expect(r.played).toEqual([]);
    r.playback.enqueue({ utterance: 4, samples: new Float32Array(0), sampleRate: 24_000, last: true });
    expect(r.played).toEqual([4]);
  });

  it('reports a sentence with no sound at all, so a failed sentence does not hold her up', () => {
    const r = rig();
    r.playback.enqueue({ utterance: 9, samples: new Float32Array(0), sampleRate: 24_000, last: true });
    expect(r.played).toEqual([9]);
  });

  it('reports each sentence once, in the order they finish', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(1, 0.1, true));
    r.playback.enqueue(r.chunk(2, 0.1, true));
    r.sources[0]!.end();
    r.sources[1]!.end();
    expect(r.played).toEqual([1, 2]);
  });

  it('drops what is sounding and queued, reports none of it, and starts afresh afterwards', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(1, 1));
    r.playback.enqueue(r.chunk(2, 1, true));
    r.playback.drop();
    expect(r.sources.every((s) => s.stopped && s.connected === null)).toBe(true);
    r.sources.forEach((s) => s.end());
    expect(r.played).toEqual([]);

    r.context.currentTime = 12;
    r.playback.enqueue(r.chunk(3, 0.1, true));
    expect(r.sources[2]!.startedAt).toBeCloseTo(12.05, 5);
    r.sources[2]!.end();
    expect(r.played).toEqual([3]);
  });

  it('routes everything through one analyser on the way to the speakers, for lip sync later', () => {
    const r = rig();
    r.playback.enqueue(r.chunk(1, 0.1, true));
    expect(r.sources[0]!.connected).toBe(r.analyser);
    expect(r.analyser.connect).toHaveBeenCalledWith(r.context.destination);
    expect(r.playback.analyser()).toBe(r.analyser);
    expect(r.createContext).toHaveBeenCalledTimes(1);
  });

  it('wakes an audio output that the browser left suspended', () => {
    const r = rig();
    r.context.state = 'suspended';
    r.playback.enqueue(r.chunk(1, 0.1, true));
    expect(r.context.resume).toHaveBeenCalled();
  });
});
