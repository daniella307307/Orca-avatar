/** Weights for the five vowel shapes a VRM face has, each 0 (closed) to 1. */
export interface Mouth {
  readonly aa: number;
  readonly ih: number;
  readonly ou: number;
  readonly ee: number;
  readonly oh: number;
}

export const CLOSED: Mouth = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };

/** Below this RMS it is room noise or the tail of a word, and the mouth is shut. */
const LEVEL_FLOOR = 0.012;
/** How far above the floor a loud syllable reaches a fully open mouth. */
const LEVEL_RANGE = 0.14;
/** A fully open mouth, short of the model's widest, which reads as shouting. */
const OPEN_GAIN = 0.85;
/** Quick to open and slower to close, so a word reads as a few shapes and not a flutter. */
const ATTACK_S = 0.025;
const RELEASE_S = 0.1;
export const SHAPE_S = 0.05;
/** The band her voice lives in. Below it is rumble, above it is hiss. */
const BAND_HZ = [120, 5000] as const;

/** Where each vowel sits on the spectrum, low to high: a low centroid is a round mouth, a high one is a spread mouth. */
const VOWEL_CENTROIDS: readonly (readonly [keyof Mouth, number])[] = [
  ['ou', 400],
  ['oh', 700],
  ['aa', 1200],
  ['ee', 2000],
  ['ih', 2800],
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function rms(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / samples.length);
}

/**
 * The magnitude-weighted mean frequency of a spectrum, in Hz, over her voice band.
 * Null when there is nothing to weigh, so the caller keeps the last shape.
 */
export function centroid(magnitudes: ArrayLike<number>, binHz: number): number | null {
  const first = Math.max(1, Math.ceil(BAND_HZ[0] / binHz));
  const last = Math.min(magnitudes.length - 1, Math.floor(BAND_HZ[1] / binHz));
  let weighted = 0;
  let total = 0;
  for (let i = first; i <= last; i++) {
    weighted += i * binHz * magnitudes[i]!;
    total += magnitudes[i]!;
  }
  return total > 0 ? weighted / total : null;
}

/** Shares of the five vowels for a centroid. They sum to 1 and only the two nearest vowels are non-zero. */
export function vowelShares(hz: number): Mouth {
  const first = VOWEL_CENTROIDS[0]!;
  const last = VOWEL_CENTROIDS[VOWEL_CENTROIDS.length - 1]!;
  const shares: Record<keyof Mouth, number> = { ...CLOSED };
  if (hz <= first[1]) shares[first[0]] = 1;
  else if (hz >= last[1]) shares[last[0]] = 1;
  else {
    const upper = VOWEL_CENTROIDS.findIndex(([, at]) => at >= hz);
    const [lowName, lowAt] = VOWEL_CENTROIDS[upper - 1]!;
    const [highName, highAt] = VOWEL_CENTROIDS[upper]!;
    const k = (hz - lowAt) / (highAt - lowAt);
    shares[lowName] = 1 - k;
    shares[highName] = k;
  }
  return shares;
}

export interface LipState {
  readonly open: number;
  readonly shape: Mouth;
}

export const SHUT: LipState = { open: 0, shape: { ...CLOSED, aa: 1 } };

const ease = (from: number, to: number, dt: number, tau: number) => from + (to - from) * (1 - Math.exp(-dt / tau));

export function advance(state: LipState, input: { readonly level: number; readonly centroidHz: number | null }, dt: number): { readonly state: LipState; readonly mouth: Mouth } {
  const target = clamp01((input.level - LEVEL_FLOOR) / LEVEL_RANGE);
  const open = ease(state.open, target, dt, target > state.open ? ATTACK_S : RELEASE_S);
  const heard = input.centroidHz === null ? null : vowelShares(input.centroidHz);
  const shape = heard ? (Object.fromEntries((Object.keys(CLOSED) as (keyof Mouth)[]).map((v) => [v, ease(state.shape[v], heard[v], dt, SHAPE_S)])) as unknown as Mouth) : state.shape;
  const scale = open * OPEN_GAIN;
  return { state: { open, shape }, mouth: { aa: shape.aa * scale, ih: shape.ih * scale, ou: shape.ou * scale, ee: shape.ee * scale, oh: shape.oh * scale } };
}

export interface Tap {
  readonly fftSize: number;
  readonly frequencyBinCount: number;
  readonly context: { readonly sampleRate: number };
  getFloatTimeDomainData(into: Float32Array<ArrayBuffer>): void;
  getByteFrequencyData(into: Uint8Array<ArrayBuffer>): void;
}

/** Reads her playing voice off the analyser. Call `sample` once per animation frame. */
export function createLipSync(tap: () => Tap): { sample(dt: number): Mouth } {
  let state = SHUT;
  let buffers: { readonly time: Float32Array<ArrayBuffer>; readonly spectrum: Uint8Array<ArrayBuffer> } | null = null;
  return {
    sample(dt) {
      const analyser = tap();
      buffers ??= { time: new Float32Array(analyser.fftSize), spectrum: new Uint8Array(analyser.frequencyBinCount) };
      analyser.getFloatTimeDomainData(buffers.time);
      analyser.getByteFrequencyData(buffers.spectrum);
      const binHz = analyser.context.sampleRate / analyser.fftSize;
      const step = advance(state, { level: rms(buffers.time), centroidHz: centroid(buffers.spectrum, binHz) }, Math.min(dt, 0.1));
      state = step.state;
      return step.mouth;
    },
  };
}
