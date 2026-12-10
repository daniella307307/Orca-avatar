import { create } from 'zustand';

/**
 * Camera director data. Presets are authored for the atelier, where she stands
 * on a 10 cm runway and is 1.72 m tall. Positions are world coordinates, except
 * for `follow` presets, which are offsets from where she is.
 */
export type CameraPresetId = 'front' | 'three-quarter' | 'side' | 'back' | 'face' | 'shoes' | 'runway-follow';

export interface CameraPreset {
  readonly label: string;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov: number;
  /** Position and target are offsets from her, and the camera tracks her along the runway. */
  readonly follow?: true;
}

export const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  front: { label: 'Front', position: [0.35, 1.3, 3.7], target: [0, 0.85, 0], fov: 34 },
  'three-quarter': { label: 'Three-quarter', position: [2.7, 1.35, 3.1], target: [0, 0.85, 0], fov: 34 },
  side: { label: 'Side', position: [4.0, 1.3, 0.3], target: [0, 0.85, 0], fov: 34 },
  back: { label: 'Back', position: [-0.4, 1.3, -3.2], target: [0, 0.85, 0], fov: 34 },
  face: { label: 'Face', position: [0.3, 1.58, 1.7], target: [0, 1.56, 0], fov: 24 },
  shoes: { label: 'Shoes', position: [0.9, 0.45, 2.0], target: [0, 0.3, 0], fov: 34 },
  'runway-follow': { label: 'Follow runway', position: [1.1, 1.1, 3.6], target: [0, 0.85, 0], fov: 34, follow: true },
};

export const CAMERA_PRESET_IDS = Object.keys(CAMERA_PRESETS) as CameraPresetId[];

/** Orbit and zoom limits, in metres and radians. Keeps the camera inside the room and above the floor. */
export const CAMERA_LIMITS = {
  minDistance: 0.9,
  maxDistance: 6.8,
  minPolar: 0.35,
  maxPolar: 1.62,
} as const;

/** Reference aspect the presets were framed for. */
const DESIGN_ASPECT = 1.5;

/**
 * Narrow views (phones, a tall stage beside a side panel) see too little of
 * the room at a fixed vertical fov, so widen it, partly, as the view narrows.
 */
export function fovForAspect(baseFov: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= DESIGN_ASPECT) return baseFov;
  const widen = Math.min((DESIGN_ASPECT / aspect) ** 0.6, 1.9);
  return (2 * Math.atan(Math.tan((baseFov * Math.PI) / 360) * widen) * 180) / Math.PI;
}

export type CameraCommand = { readonly kind: 'zoom' | 'rotate'; readonly amount: number; readonly id: number };

interface CameraDirector {
  preset: CameraPresetId;
  /** Latest nudge from the on-screen buttons or keyboard. The director applies each `id` once. */
  command: CameraCommand | null;
  setPreset(id: CameraPresetId): void;
  nudge(kind: CameraCommand['kind'], amount: number): void;
}

/** Which view she is being watched from. Not persisted: every visit starts at the front. */
export const useCameraDirector = create<CameraDirector>((set, get) => ({
  preset: 'front',
  command: null,
  setPreset: (preset) => set({ preset }),
  nudge: (kind, amount) => set({ command: { kind, amount, id: (get().command?.id ?? 0) + 1 } }),
}));
