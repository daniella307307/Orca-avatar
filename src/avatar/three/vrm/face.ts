import type { VRMExpressionPresetName } from '@pixiv/three-vrm';
import type { MouthSource } from '../../mouth';
import type { Expression } from '../poses';

export const FACE = ['relaxed', 'happy', 'surprised', 'aa', 'ih', 'ou', 'ee', 'oh', 'blink'] as const satisfies readonly VRMExpressionPresetName[];
export type FaceExpression = (typeof FACE)[number];
export type FaceWeights = Record<FaceExpression, number>;

export const BLANK_FACE: Readonly<FaceWeights> = { relaxed: 0, happy: 0, surprised: 0, aa: 0, ih: 0, ou: 0, ee: 0, oh: 0, blink: 0 };

/**
 * three-vrm looks a name up exactly, and a VRM 0.x model has no `surprised` preset, so it names its own in any case
 * it likes.
 */
export function faceExpressionNames(names: readonly string[]): Partial<Record<FaceExpression, string>> {
  const named: Partial<Record<FaceExpression, string>> = {};
  for (const expression of FACE) {
    const name = names.find((n) => n === expression) ?? names.find((n) => n.toLowerCase() === expression);
    if (name) named[expression] = name;
  }
  return named;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function expressionWeights(e: Expression, blink: number): FaceWeights {
  return {
    relaxed: clamp01(e.smile * 0.45),
    happy: clamp01((e.smile - 0.6) * 1.6),
    surprised: clamp01(e.browUp * 0.45),
    aa: clamp01(e.mouthOpen * 0.9),
    ih: 0,
    ou: 0,
    ee: 0,
    oh: 0,
    blink,
  };
}

interface FaceFrame {
  readonly expression: Expression;
  readonly blink: number;
  readonly voice: MouthSource | null;
  readonly dt: number;
  readonly ease: number;
  readonly reducedMotion: boolean;
}

export function nextFace(face: Readonly<FaceWeights>, { expression, blink, voice, dt, ease, reducedMotion }: FaceFrame): FaceWeights {
  const next = expressionWeights(expression, blink);
  const spoken = reducedMotion ? null : (voice?.(dt) ?? null);
  if (spoken) Object.assign(next, spoken);
  for (const key of FACE) {
    const alreadyEased = key === 'blink' || (spoken !== null && key in spoken);
    if (!alreadyEased) next[key] = face[key] + (next[key] - face[key]) * ease;
  }
  return next;
}
