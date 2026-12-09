import { useSyncExternalStore } from 'react';

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualitySettings {
  readonly tier: QualityTier;
  readonly dpr: [number, number];
  /** Frame cap when only small views are on screen, or always on the low tier. */
  readonly idleFps: number;
  readonly propLights: boolean;
  readonly segments: number;
  readonly environmentLighting: boolean;
  readonly sparkles: boolean;
}

const SETTINGS: Record<QualityTier, QualitySettings> = {
  low: { tier: 'low', dpr: [0.75, 1], idleFps: 24, propLights: false, segments: 14, environmentLighting: false, sparkles: false },
  medium: { tier: 'medium', dpr: [1, 1.5], idleFps: 30, propLights: true, segments: 22, environmentLighting: true, sparkles: true },
  high: { tier: 'high', dpr: [1, 2], idleFps: 30, propLights: true, segments: 32, environmentLighting: true, sparkles: true },
};

/** Coarse device-capability guess. Cheap, synchronous, and never blocks render. */
export function detectQuality(): QualitySettings {
  if (typeof navigator === 'undefined') return SETTINGS.medium;
  const forced = new URLSearchParams(window.location.search).get('quality');
  if (forced === 'low' || forced === 'medium' || forced === 'high') return SETTINGS[forced];
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const smallTouch = window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 768;
  if (cores <= 2 || memory <= 2 || smallTouch || isSoftwareRenderer()) return SETTINGS.low;
  if (cores >= 8 && memory >= 8) return SETTINGS.high;
  return SETTINGS.medium;
}

/** CPU rasterisers (SwiftShader, llvmpipe) are 10-100x slower per pixel than any GPU. */
function isSoftwareRenderer(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|softpipe/i.test(renderer);
  } catch {
    return false;
  }
}

let webgl: boolean | undefined;
export function hasWebGL(): boolean {
  if (webgl !== undefined) return webgl;
  try {
    const canvas = document.createElement('canvas');
    webgl = !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    webgl = false;
  }
  return webgl;
}

function mediaHook(query: string) {
  const subscribe = (cb: () => void) => {
    const mql = window.matchMedia?.(query);
    mql?.addEventListener('change', cb);
    return () => mql?.removeEventListener('change', cb);
  };
  const get = () => window.matchMedia?.(query).matches ?? false;
  return () => useSyncExternalStore(subscribe, get, () => false);
}

export const usePrefersReducedMotion = mediaHook('(prefers-reduced-motion: reduce)');

const subscribeVisibility = (cb: () => void) => {
  document.addEventListener('visibilitychange', cb);
  return () => document.removeEventListener('visibilitychange', cb);
};
export const usePageVisible = () => useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => true);
