import type { Profile } from './geometry';

/**
 * Scorpio Muse's body plan, in metres. One source of truth so every outfit,
 * hairstyle and accessory lines up on the same silhouette.
 */
export const BODY = {
  hipsY: 0.95,
  spine: [0, 0.1, 0],
  chest: [0, 0.17, 0],
  neck: [0, 0.19, 0],
  head: [0, 0.085, 0],
  shoulder: [0.165, 0.135, 0],
  upperArm: 0.27,
  forearm: 0.24,
  hip: [0.092, -0.04, 0],
  thigh: 0.42,
  shin: 0.41,
  headRadius: 0.108,
} as const;

export const PROFILES = {
  pelvis: [[0.001, -0.135], [0.1, -0.128], [0.158, -0.085], [0.176, -0.035], [0.168, 0.025], [0.14, 0.075], [0.114, 0.12]],
  waist: [[0.116, -0.04], [0.108, 0.02], [0.112, 0.07], [0.128, 0.13], [0.134, 0.16]],
  upperChest: [[0.134, -0.02], [0.148, 0.04], [0.152, 0.09], [0.158, 0.13], [0.13, 0.175], [0.055, 0.2], [0.001, 0.205]],
  upperArm: [[0.001, 0.025], [0.046, 0], [0.045, -0.09], [0.037, -0.24], [0.033, -0.27]],
  forearm: [[0.034, 0], [0.034, -0.05], [0.026, -0.21], [0.022, -0.24]],
  thigh: [[0.001, 0.05], [0.092, 0.02], [0.092, -0.08], [0.074, -0.3], [0.051, -0.42]],
  shin: [[0.05, 0.005], [0.062, -0.1], [0.048, -0.24], [0.029, -0.39], [0.027, -0.41]],
} as const satisfies Record<string, Profile>;

/** Torso depth relative to width: gives an oval, not a cylinder. */
export const TORSO_DEPTH = 0.7;
