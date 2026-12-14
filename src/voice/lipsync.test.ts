import { advance, centroid, CLOSED, createLipSync, rms, SHAPE_S, SHUT, vowelShares, type LipState, type Mouth, type Tap } from './lipsync';
import { createPlayback } from './playback';

const RATE = 48_000;
const FFT = 1024;
const BIN_HZ = RATE / FFT;

const sine = (hz: number, amplitude: number, n = FFT) => Float32Array.from({ length: n }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / RATE));
/** A spectrum with all its energy in the bin nearest `hz`. */
const peakAt = (hz: number) => Uint8Array.from({ length: FFT / 2 }, (_, i) => (i === Math.round(hz / BIN_HZ) ? 200 : 0));

/** Runs frames of steady sound until the mouth settles, as the animation loop would. */
function hold(level: number, hz: number | null, from: LipState = SHUT, frames = 30) {
  let state = from;
  let mouth: Mouth = CLOSED;
  for (let i = 0; i < frames; i++) ({ state, mouth } = advance(state, { level, centroidHz: hz }, 1 / 60));
  return { state, mouth };
}
const strongest = (mouth: Mouth) => (Object.entries(mouth) as [keyof Mouth, number][]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];

describe('how loud it is', () => {
  it('is zero for silence and the amplitude over root two for a sine', () => {
    expect(rms(new Float32Array(256))).toBe(0);
    expect(rms(new Float32Array(0))).toBe(0);
    expect(rms(sine(300, 0.5))).toBeCloseTo(0.5 / Math.SQRT2, 2);
  });
});

describe('where the sound sits', () => {
  it('reads the frequency of a single peak, to within a bin', () => {
    for (const hz of [400, 1200, 2800]) expect(Math.abs(centroid(peakAt(hz), BIN_HZ)! - hz)).toBeLessThan(BIN_HZ);
  });

  it('has none for silence, and ignores rumble and hiss outside her voice', () => {
    expect(centroid(new Uint8Array(FFT / 2), BIN_HZ)).toBeNull();
    expect(centroid(peakAt(40), BIN_HZ)).toBeNull();
    expect(centroid(peakAt(12_000), BIN_HZ)).toBeNull();
  });
});

describe('which vowel', () => {
  it('shares sum to one, spread over at most two neighbouring vowels', () => {
    for (let hz = 0; hz <= 6000; hz += 137) {
      const shares = Object.values(vowelShares(hz));
      expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
      expect(shares.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
    }
  });

  it.each([
    [200, 'ou'],
    [700, 'oh'],
    [1200, 'aa'],
    [2000, 'ee'],
    [4500, 'ih'],
  ] as const)('is mostly %s hertz to %s', (hz, vowel) => {
    expect(strongest(vowelShares(hz))).toBe(vowel);
  });
});

describe('the mouth', () => {
  it('is closed in silence', () => {
    const { mouth } = hold(0, null);
    for (const weight of Object.values(mouth)) expect(weight).toBeLessThan(0.001);
  });

  it('stays closed for room noise below the floor', () => {
    expect(Math.max(...Object.values(hold(0.005, 1200).mouth))).toBeLessThan(0.001);
  });

  it('opens round for loud low sound', () => {
    const { mouth } = hold(0.2, 400);
    expect(['ou', 'oh']).toContain(strongest(mouth));
    expect(mouth.ou + mouth.oh).toBeGreaterThan(0.6);
    expect(mouth.ih + mouth.ee).toBeLessThan(0.05);
  });

  it('opens wide for loud middle sound', () => {
    const { mouth } = hold(0.2, 1200);
    expect(strongest(mouth)).toBe('aa');
    expect(mouth.aa).toBeGreaterThan(0.6);
  });

  it('spreads for loud high sound', () => {
    const { mouth } = hold(0.2, 3500);
    expect(['ih', 'ee']).toContain(strongest(mouth));
    expect(mouth.ih + mouth.ee).toBeGreaterThan(0.6);
    expect(mouth.ou + mouth.oh).toBeLessThan(0.05);
  });

  it('opens less for quiet sound than for loud', () => {
    const total = (m: Mouth) => Object.values(m).reduce((a, b) => a + b, 0);
    expect(total(hold(0.05, 1200).mouth)).toBeLessThan(total(hold(0.2, 1200).mouth));
    expect(total(hold(0.05, 1200).mouth)).toBeGreaterThan(0);
  });

  it('never leaves the range a face can take', () => {
    for (const level of [0, 0.05, 0.5, 5]) for (const hz of [null, 100, 1500, 9000]) for (const weight of Object.values(hold(level, hz).mouth)) {
      expect(weight).toBeGreaterThanOrEqual(0);
      expect(weight).toBeLessThanOrEqual(1);
    }
  });

  it('opens faster than it closes', () => {
    const quick = advance(SHUT, { level: 0.2, centroidHz: 1200 }, 1 / 60).state.open;
    const open = hold(0.2, 1200).state;
    const slow = advance(open, { level: 0, centroidHz: null }, 1 / 60).state.open;
    expect(quick).toBeGreaterThan(0.3);
    expect(open.open - slow).toBeLessThan(quick);
    expect(slow).toBeGreaterThan(0.5 * open.open);
  });

  it('keeps the last shape through a gap with no sound to read, instead of snapping back', () => {
    const spoken = hold(0.2, 3500).state;
    const gap = advance(spoken, { level: 0.2, centroidHz: null }, 1 / 60).state;
    expect(gap.shape).toEqual(spoken.shape);
  });
});

describe('reading her voice off the analyser', () => {
  const tapOf = (time: () => Float32Array, spectrum: () => Uint8Array): Tap => ({
    fftSize: FFT,
    frequencyBinCount: FFT / 2,
    context: { sampleRate: RATE },
    getFloatTimeDomainData: (into) => into.set(time()),
    getByteFrequencyData: (into) => into.set(spectrum()),
  });
  const frames = (lip: ReturnType<typeof createLipSync>, n = 20) => Array.from({ length: n }, () => lip.sample(1 / 60)).at(-1)!;

  it('keeps her mouth shut for silence and moves the matching vowel for a loud tone', () => {
    const silent = createLipSync(() => tapOf(() => new Float32Array(FFT), () => new Uint8Array(FFT / 2)));
    expect(Math.max(...Object.values(frames(silent)))).toBeLessThan(0.001);

    const low = createLipSync(() => tapOf(() => sine(400, 0.4), () => peakAt(400)));
    expect(['ou', 'oh']).toContain(strongest(frames(low)));
    const high = createLipSync(() => tapOf(() => sine(3500, 0.4), () => peakAt(3500)));
    expect(['ih', 'ee']).toContain(strongest(frames(high)));
  });

  it('closes again once the sound stops', () => {
    let loud = true;
    const lip = createLipSync(() => tapOf(() => (loud ? sine(1200, 0.4) : new Float32Array(FFT)), () => peakAt(1200)));
    expect(frames(lip).aa).toBeGreaterThan(0.5);
    loud = false;
    expect(frames(lip, 40).aa).toBeLessThan(0.01);
  });

  it('survives one long frame, such as a hidden tab coming back', () => {
    const lip = createLipSync(() => tapOf(() => sine(1200, 0.4), () => peakAt(1200)));
    const mouth = lip.sample(30);
    for (const weight of Object.values(mouth)) expect(weight).toBeLessThanOrEqual(1);
  });

  it('takes a new vowel within its own easing, read off the analyser her playback builds', () => {
    let hz = 400;
    const analyser = specAnalyser(() => hz);
    const playback = createPlayback({ createContext: () => ({ createAnalyser: () => analyser, destination: {} }) as unknown as AudioContext, played: () => undefined });
    const lip = createLipSync(playback.analyser);
    frames(lip, 30);
    hz = 2800;
    const mouth = frames(lip, Math.round(3 * SHAPE_S * 60));
    expect(mouth.ih / Object.values(mouth).reduce((a, b) => a + b, 0)).toBeGreaterThan(0.9);
  });
});

/**
 * An AnalyserNode playing a steady tone, with its frequency data made as the Web Audio spec says: each read blends
 * the new magnitudes into the last by `smoothingTimeConstant`, then maps -100 to -30 dB onto a byte.
 */
function specAnalyser(tone: () => number) {
  const smoothed = new Float64Array(FFT / 2);
  return {
    fftSize: 2048,
    smoothingTimeConstant: 0.8,
    get frequencyBinCount() {
      return this.fftSize / 2;
    },
    context: { sampleRate: RATE },
    connect: () => undefined,
    getFloatTimeDomainData: (into: Float32Array) => into.set(sine(tone(), 0.4, into.length)),
    getByteFrequencyData(into: Uint8Array) {
      const bin = Math.round(tone() / BIN_HZ);
      for (let k = 0; k < into.length; k++) {
        smoothed[k] = this.smoothingTimeConstant * smoothed[k]! + (1 - this.smoothingTimeConstant) * (k === bin ? 0.1 : 0);
        into[k] = Math.max(0, Math.min(255, Math.floor((255 * (20 * Math.log10(smoothed[k]!) + 100)) / 70)));
      }
    },
  };
}
