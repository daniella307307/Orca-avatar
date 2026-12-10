import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import type { RigidKind } from './recipe';
import type { Tone } from './model';

/**
 * Rigid garments and accessories as primitive-part lists mounted on humanoid
 * bones. Pure data: the renderer turns each part into a mesh. All coordinates
 * are in the bone's local frame at the stand-in's scale (+Z forward, +Y up,
 * +X her left), fitted to the stand-in's measured bones like accessories.tsx.
 */

type Vec3 = readonly [number, number, number];

export type Primitive =
  | { readonly type: 'sphere'; readonly radius: number }
  | { readonly type: 'box'; readonly size: Vec3 }
  /** Open-ended when `open` is set (brims). */
  | { readonly type: 'cylinder'; readonly top: number; readonly bottom: number; readonly height: number; readonly open?: boolean; readonly arc?: number }
  | { readonly type: 'torus'; readonly radius: number; readonly tube: number; readonly arc?: number }
  | { readonly type: 'cone'; readonly radius: number; readonly height: number }
  /** A round cord of `radius` along a smooth curve through `points` (a loop when `closed`): straps, handles, frames. */
  | { readonly type: 'tube'; readonly points: readonly Vec3[]; readonly radius: number; readonly closed?: boolean };

/** How a part is surfaced: toon cloth in the item's colours, polished metal, pearl, or tinted glass. */
export type Finish = 'cloth' | 'metal' | 'pearl' | 'glass';

export interface RigidPart {
  readonly shape: Primitive;
  readonly position: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: Vec3;
  readonly tone: Tone;
  readonly finish: Finish;
  readonly outline?: boolean;
}

export interface Mount {
  readonly bone: VRMHumanBoneName;
  readonly position: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: number;
  readonly parts: readonly RigidPart[];
}

const P = Math.PI;
const ARM_DOWN_L: Vec3 = [0, 0, P / 2];
const ARM_DOWN_R: Vec3 = [0, 0, -P / 2];

const cloth = (shape: Primitive, position: Vec3, tone: Tone = 'primary', extra: Partial<RigidPart> = {}): RigidPart => ({ shape, position, tone, finish: 'cloth', outline: true, ...extra });
const metal = (shape: Primitive, position: Vec3, extra: Partial<RigidPart> = {}): RigidPart => ({ shape, position, tone: 'primary', finish: 'metal', ...extra });
/** Head-frame ear and eye landmarks, derived from the sunglasses and hoop anchors. */
const EAR: Vec3 = [0.091, 0.002, 0.012];
const EYE_Y = 0.064;
const EYE_Z = 0.092;

/** A cat-eye rim: an ellipse whose outer corner sweeps up and out into a point, as a closed outline around the lens centre. */
function catEyeRim(side: number): Vec3[] {
  const n = 28;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * P * 2;
    const bump = Math.exp(-(((a - 0.55 + P * 2) % (P * 2)) ** 2) / 0.16) + Math.exp(-((a - 0.55) ** 2) / 0.16);
    const x = Math.cos(a) * 0.03 + bump * 0.011;
    const y = Math.sin(a) * (Math.sin(a) > 0 ? 0.021 : 0.016) + bump * 0.014 - (Math.cos(a) < -0.6 ? 0.003 : 0);
    return [side * x, y, 0] as Vec3;
  });
}

function frames(round: boolean, wing: boolean): RigidPart[] {
  const lens = (side: number): RigidPart[] => {
    const x = side * 0.045;
    if (wing)
      return [
        cloth({ type: 'tube', radius: 0.0026, points: catEyeRim(side), closed: true }, [x, EYE_Y, EYE_Z], 'primary', { outline: false }),
        { shape: { type: 'sphere', radius: 1 }, position: [x + side * 0.003, EYE_Y + 0.003, EYE_Z - 0.001], rotation: [0, 0, side * 0.2], scale: [0.031, 0.02, 0.0012], tone: 'dark', finish: 'glass' },
      ];
    const scale: Vec3 = round ? [1, 1, 1] : [1, 0.82, 1];
    const rot: Vec3 = round ? [0, 0, 0] : [0, 0, P / 4];
    return [
      cloth({ type: 'torus', radius: round ? 0.026 : 0.03, tube: round ? 0.0022 : 0.0024 }, [x, EYE_Y, EYE_Z], 'primary', { scale, rotation: rot, outline: false }),
      { shape: { type: 'sphere', radius: 0.026 }, position: [x, EYE_Y, EYE_Z - 0.001], scale: [1, round ? 1 : 0.8, 0.04], tone: 'dark', finish: 'glass' },
    ];
  };
  const parts = [...lens(-1), ...lens(1)];
  parts.push(cloth({ type: 'box', size: [0.018, 0.003, 0.003] }, [0, EYE_Y + 0.008, EYE_Z], 'primary', { outline: false }));
  for (const side of [-1, 1]) parts.push(cloth({ type: 'box', size: [0.003, 0.003, 0.092] }, [side * 0.077, EYE_Y + 0.005, EYE_Z - 0.046], 'primary', { outline: false }));
  return parts;
}

/**
 * Points of a band that lies over the crown from ear to ear, on an ellipsoid
 * of half-axes (a, b, c) around the head centre, in a plane tilted back by
 * `tilt` so the front sits low at the hairline and the top clears the crown.
 */
function bandOverCrown(a: number, b: number, c: number, tilt: number, from: number, steps = 20): Vec3[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const phi = from + (i / steps) * (P - 2 * from);
    const k = Math.sqrt((Math.cos(phi) / a) ** 2 + (Math.sin(phi) * Math.cos(tilt) / b) ** 2 + (Math.sin(phi) * Math.sin(tilt) / c) ** 2);
    const r = 1 / k;
    return [r * Math.cos(phi), r * Math.sin(phi) * Math.cos(tilt), -r * Math.sin(phi) * Math.sin(tilt)] as Vec3;
  });
}

/** A ring of beads on the necklace ellipse, in the pendant frame. */
function beads(count: number, radius: number): RigidPart[] {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * P * 2;
    return { shape: { type: 'sphere', radius: 0.0062 } as Primitive, position: [Math.sin(a) * radius, 0.15 + Math.cos(a) * radius * 0.2 - Math.abs(Math.sin(a)) * 0.01, Math.cos(a) * radius * 0.62 + 0.03] as Vec3, tone: 'primary' as Tone, finish: 'pearl' as Finish };
  });
}

/**
 * The trunk of the stand-in at heights from hip to shoulder, as measured by the
 * body model: world height, section centre depth (model space, -Z is forward),
 * half width and half depth. Bags use it to lay straps on the body.
 */
const TRUNK: readonly (readonly [number, number, number, number])[] = [
  [0.85, -0.076, 0.26, 0.049],
  [0.9, -0.023, 0.239, 0.097],
  [0.95, 0.043, 0.219, 0.125],
  [1.0, 0.025, 0.197, 0.118],
  [1.05, -0.023, 0.171, 0.14],
  [1.1, -0.034, 0.133, 0.113],
  [1.15, -0.041, 0.103, 0.092],
  [1.2, -0.041, 0.091, 0.084],
  [1.25, -0.052, 0.117, 0.102],
  [1.3, -0.044, 0.121, 0.106],
  [1.35, -0.024, 0.111, 0.089],
  [1.4, -0.002, 0.05, 0.057],
];
/** The spine bone's rest height and depth: the origin of the torso mounts below. */
const SPINE = { y: 1.063, z: -0.018 };

/** The trunk section at a world height, with its centre in the torso mount's depth axis (+Z forward). */
function trunkAt(y: number): { cz: number; rx: number; rz: number } {
  const i = Math.max(0, Math.min(TRUNK.length - 2, TRUNK.findIndex((r) => r[0] > y) - 1));
  const a = TRUNK[Math.max(0, i)]!;
  const b = TRUNK[Math.max(0, i) + 1]!;
  const t = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0])));
  const mix = (k: 1 | 2 | 3): number => a[k] + (b[k] - a[k]) * t;
  return { cz: -(mix(1) + SPINE.z), rx: mix(2), rz: mix(3) };
}

/**
 * A point on the front (`side` 1) or back (-1) of the trunk at world height `y`
 * and sideways offset `x` (+X her left), `lift` off the skin, in the torso mount's frame.
 */
function onTrunk(y: number, x: number, side: 1 | -1, lift = 0.014): Vec3 {
  const s = trunkAt(y);
  const u = Math.max(-0.97, Math.min(0.97, x / (s.rx + lift)));
  return [x, y - SPINE.y, s.cz + side * (s.rz + lift) * Math.sqrt(1 - u * u)];
}

/** A strap over the front and back of the trunk from `from` to `to` (x, world y), with the bag end at the side. */
function trunkStrap(from: readonly [number, number], to: readonly [number, number], side: 1 | -1, bagZ: number, steps = 9): Vec3[] {
  const pts: Vec3[] = [[to[0], to[1] - SPINE.y, bagZ]];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Ease so the strap leaves the bag vertically and meets the shoulder at an angle.
    const e = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
    pts.push(onTrunk(to[1] + (from[1] - to[1]) * e, to[0] + (from[0] - to[0]) * e, side));
  }
  return pts;
}

const HEAD = (parts: RigidPart[], position: Vec3 = [0, 0, 0], rotation?: Vec3): Mount => ({ bone: 'head', position, ...(rotation ? { rotation } : {}), parts });
const WRIST = (parts: RigidPart[]): Mount[] => [
  { bone: 'leftHand', position: [-0.005, 0, 0], rotation: ARM_DOWN_L, scale: 0.85, parts },
  { bone: 'rightHand', position: [0.005, 0, 0], rotation: ARM_DOWN_R, scale: 0.85, parts },
];

type Builder = (size: number) => Mount[];

/** One entry per RigidKind, so an item recipe is just a name, a size and colours. */
const BUILDERS: Record<RigidKind, Builder> = {
  beret: () => [
    HEAD([
      cloth({ type: 'sphere', radius: 1 }, [0.012, 0.212, 0.0], 'primary', { scale: [0.145, 0.06, 0.15], rotation: [-0.08, 0, 0.14] }),
      cloth({ type: 'cylinder', top: 0.004, bottom: 0.005, height: 0.022 }, [0.02, 0.267, 0.0], 'secondary'),
    ]),
  ],
  'bucket-hat': () => [
    HEAD([
      cloth({ type: 'cylinder', top: 0.118, bottom: 0.132, height: 0.085 }, [0, 0.192, 0]),
      cloth({ type: 'cylinder', top: 0.21, bottom: 0.135, height: 0.025, open: true }, [0, 0.155, 0], 'primary'),
      cloth({ type: 'torus', radius: 0.131, tube: 0.006 }, [0, 0.169, 0], 'secondary', { rotation: [P / 2, 0, 0], outline: false }),
    ]),
  ],
  'sun-hat': () => [
    HEAD([
      cloth({ type: 'cylinder', top: 0.115, bottom: 0.128, height: 0.09 }, [0, 0.202, 0]),
      cloth({ type: 'cylinder', top: 0.33, bottom: 0.132, height: 0.04, open: true }, [0, 0.165, 0]),
      cloth({ type: 'torus', radius: 0.128, tube: 0.008 }, [0, 0.177, 0], 'secondary', { rotation: [P / 2, 0, 0], outline: false }),
    ]),
  ],
  cap: () => [
    HEAD([
      cloth({ type: 'sphere', radius: 1 }, [0, 0.177, -0.005], 'primary', { scale: [0.128, 0.095, 0.135] }),
      cloth({ type: 'cylinder', top: 0.1, bottom: 0.105, height: 0.008, arc: P }, [0, 0.172, 0.115], 'secondary', { rotation: [0.12, -P / 2 + P / 2, 0] }),
      cloth({ type: 'box', size: [0.006, 0.006, 0.006] }, [0, 0.272, -0.005], 'secondary'),
    ]),
  ],
  'tote-bag': () => [
    // Over her right shoulder, the bag at her right hip.
    { bone: 'spine', position: [0, 0, 0], parts: [
      cloth({ type: 'box', size: [0.075, 0.3, 0.32] }, [-0.25, 0.925 - SPINE.y, -0.07]),
      cloth({ type: 'box', size: [0.079, 0.03, 0.324] }, [-0.25, 1.075 - SPINE.y, -0.07], 'secondary', { outline: false }),
      cloth({ type: 'tube', radius: 0.007, points: [[-0.25, 1.09 - SPINE.y, 0.07], [-0.245, 1.2 - SPINE.y, 0.06], [-0.19, 1.34 - SPINE.y, 0.05], [-0.115, 1.42 - SPINE.y, 0.0], [-0.19, 1.34 - SPINE.y, -0.09], [-0.245, 1.2 - SPINE.y, -0.11], [-0.25, 1.09 - SPINE.y, -0.21]] }, [0, 0, 0], 'secondary', { outline: false }),
    ] },
  ],
  'shoulder-bag': () => [
    // Cross-body: strap from her left shoulder across chest and back to a small bag at her right hip.
    { bone: 'spine', position: [0, 0, 0], parts: [
      cloth({ type: 'box', size: [0.07, 0.17, 0.25] }, [-0.245, 0.94 - SPINE.y, -0.05]),
      cloth({ type: 'box', size: [0.074, 0.075, 0.254] }, [-0.245, 0.985 - SPINE.y, -0.05], 'secondary', { outline: false }),
      metal({ type: 'box', size: [0.078, 0.012, 0.03] }, [-0.245, 0.985 - SPINE.y, 0.07]),
      cloth({ type: 'tube', radius: 0.006, points: trunkStrap([0.12, 1.41], [-0.24, 1.03], 1, 0.06) }, [0, 0, 0], 'secondary', { outline: false }),
      cloth({ type: 'tube', radius: 0.006, points: trunkStrap([0.12, 1.41], [-0.24, 1.03], -1, -0.16) }, [0, 0, 0], 'secondary', { outline: false }),
    ] },
  ],
  clutch: () => [
    // Held by the fingertips of her left hand, the long edge across the hand.
    { bone: 'leftHand', position: [-0.005, 0, 0], rotation: ARM_DOWN_L, scale: 1, parts: [
      cloth({ type: 'box', size: [0.032, 0.13, 0.25] }, [-0.02, -0.12, 0.0]),
      cloth({ type: 'box', size: [0.036, 0.04, 0.254] }, [-0.02, -0.07, 0.0], 'secondary', { outline: false }),
      metal({ type: 'sphere', radius: 0.012 }, [-0.04, -0.075, 0.0]),
    ] },
  ],
  'mini-backpack': () => [
    { bone: 'spine', position: [0, 0, 0], parts: [
      cloth({ type: 'sphere', radius: 1 }, [0, 1.235 - SPINE.y, -0.155], 'primary', { scale: [0.105, 0.14, 0.075] }),
      cloth({ type: 'sphere', radius: 1 }, [0, 1.19 - SPINE.y, -0.222], 'secondary', { scale: [0.075, 0.07, 0.03], outline: false }),
      cloth({ type: 'sphere', radius: 1 }, [0, 1.335 - SPINE.y, -0.16], 'secondary', { scale: [0.03, 0.02, 0.012], outline: false }),
      ...[-1, 1].map((s) =>
        cloth({ type: 'tube', radius: 0.012, points: [
          [s * 0.07, 1.34 - SPINE.y, -0.115],
          [s * 0.085, 1.41 - SPINE.y, -0.05],
          onTrunk(1.415, s * 0.1, 1, 0.012),
          onTrunk(1.3, s * 0.115, 1, 0.012),
          onTrunk(1.2, s * 0.115, 1, 0.012),
          [s * 0.145, 1.17 - SPINE.y, -0.03],
          [s * 0.1, 1.13 - SPINE.y, -0.115],
        ] }, [0, 0, 0], 'secondary', { outline: false })),
    ] },
  ],
  watch: () => [
    { bone: 'leftHand', position: [-0.005, 0, 0], rotation: ARM_DOWN_L, scale: 0.85, parts: [
      cloth({ type: 'torus', radius: 0.03, tube: 0.0075 }, [0, 0, 0], 'secondary', { rotation: [P / 2, 0, 0], outline: false }),
      metal({ type: 'cylinder', top: 0.02, bottom: 0.02, height: 0.01 }, [0, 0.0, 0.034], { rotation: [P / 2, 0, 0] }),
      { shape: { type: 'cylinder', top: 0.016, bottom: 0.016, height: 0.002 }, position: [0, 0, 0.0395], rotation: [P / 2, 0, 0], tone: 'dark', finish: 'glass' },
    ] },
  ],
  'round-glasses': () => [HEAD(frames(true, false))],
  'square-glasses': () => [HEAD(frames(false, false))],
  'cat-eye-glasses': () => [HEAD(frames(false, true))],
  studs: () => [HEAD([1, -1].map((s) => metal({ type: 'sphere', radius: 0.0095 }, [s * EAR[0], EAR[1], EAR[2]])))],
  'drop-earrings': () => [
    HEAD(
      [1, -1].flatMap((s) => [
        metal({ type: 'sphere', radius: 0.005 }, [s * EAR[0], EAR[1] + 0.004, EAR[2]]),
        metal({ type: 'cylinder', top: 0.0012, bottom: 0.0012, height: 0.022 }, [s * EAR[0], EAR[1] - 0.008, EAR[2]]),
        cloth({ type: 'cone', radius: 0.011, height: 0.03 }, [s * EAR[0], EAR[1] - 0.03, EAR[2]], 'secondary', { rotation: [P, 0, 0], outline: false }),
      ]),
    ),
  ],
  'chain-necklace': () => [
    { bone: 'upperChest', position: [0, -0.076, 0.03], parts: [
      metal({ type: 'torus', radius: 0.06, tube: 0.0022 }, [0, 0.17, 0.02], { rotation: [P / 2 - 0.35, 0, 0], scale: [1, 0.85, 1] }),
      metal({ type: 'sphere', radius: 0.009 }, [0, 0.126, 0.098]),
    ] },
  ],
  'pearl-necklace': () => [{ bone: 'upperChest', position: [0, -0.076, 0.03], parts: beads(30, 0.062) }],
  bangle: () => WRIST([metal({ type: 'torus', radius: 0.033, tube: 0.0085 }, [0, 0.0, 0], { rotation: [P / 2, 0, 0] }), metal({ type: 'torus', radius: 0.033, tube: 0.0085 }, [0, 0.02, 0], { rotation: [P / 2, 0, 0] })]),
  bow: () => [
    HEAD([
      cloth({ type: 'sphere', radius: 1 }, [-0.03, 0.232, 0.045], 'primary', { scale: [0.034, 0.022, 0.012], rotation: [0.5, 0, 0.45] }),
      cloth({ type: 'sphere', radius: 1 }, [0.03, 0.232, 0.045], 'primary', { scale: [0.034, 0.022, 0.012], rotation: [0.5, 0, -0.45] }),
      cloth({ type: 'sphere', radius: 0.011 }, [0, 0.232, 0.047], 'secondary'),
    ], [0.055, 0, -0.01]),
  ],
  // The ponytail leaves the crown on her left; the ring wraps its base and tilts with it.
  scrunchie: () => [HEAD([
    cloth({ type: 'torus', radius: 0.036, tube: 0.0145 }, [0, 0, 0], 'primary', { rotation: [P / 2, 0, 0], scale: [1, 1, 0.9] }),
    cloth({ type: 'torus', radius: 0.036, tube: 0.0145 }, [0, -0.02, 0], 'primary', { rotation: [P / 2, 0, 0], scale: [0.92, 0.92, 0.9] }),
  ], [0.118, 0.186, 0.0], [0, 0, 0.26])],
  'hair-clip': () => [HEAD([metal({ type: 'box', size: [0.034, 0.008, 0.006] }, [0.11, 0.15, 0.03], { rotation: [0, 0.5, -0.4] }), cloth({ type: 'sphere', radius: 0.007 }, [0.112, 0.15, 0.034], 'secondary', { outline: false })])],
  headband: () => [HEAD([cloth({ type: 'tube', radius: 0.012, points: bandOverCrown(0.12, 0.28, 0.175, 0.2, 0.3) }, [0, 0.0, -0.005], 'primary', { outline: false })])],
  // A top-knot: a coiled bun of three overlapping lobes with a band round its base, sitting on the crown.
  bun: () => [HEAD([
    cloth({ type: 'sphere', radius: 1 }, [0, 0.252, -0.03], 'primary', { scale: [0.056, 0.05, 0.056] }),
    cloth({ type: 'sphere', radius: 1 }, [0.022, 0.275, -0.03], 'primary', { scale: [0.04, 0.036, 0.04], rotation: [0, 0, -0.5] }),
    cloth({ type: 'sphere', radius: 1 }, [-0.02, 0.278, -0.026], 'primary', { scale: [0.036, 0.034, 0.038] }),
    cloth({ type: 'torus', radius: 0.047, tube: 0.007 }, [0, 0.226, -0.03], 'secondary', { rotation: [P / 2, 0, 0], outline: false }),
  ])],
};

/** The mounts and parts for a rigid kind at a size multiplier. */
export function buildRigid(kind: RigidKind, size: number): Mount[] {
  return BUILDERS[kind](size).map((m) => ({ ...m, scale: (m.scale ?? 1) * size }));
}

