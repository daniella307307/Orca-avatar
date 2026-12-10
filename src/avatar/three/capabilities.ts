import { useSyncExternalStore } from 'react';

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualitySettings {
  readonly tier: QualityTier;
  readonly dpr: [number, number];
  /** Frame cap when only small views are on screen, or always on the low tier. */
  readonly idleFps: number;
  readonly propLights: boolean;
  readonly environmentLighting: boolean;
  readonly sparkles: boolean;
  /** `contact`: a baked-style blob under props and her. `soft`: real shadow maps from the key light. */
  readonly shadows: 'none' | 'contact' | 'soft';
  /** `floor`: a low-resolution reflection on the runway. `mirror`: also real reflections in the full-length mirrors. */
  readonly reflections: 'none' | 'floor' | 'mirror';
}

const SETTINGS: Record<QualityTier, QualitySettings> = {
  low: { tier: 'low', dpr: [0.75, 1], idleFps: 24, propLights: false, environmentLighting: false, sparkles: false, shadows: 'none', reflections: 'none' },
  medium: { tier: 'medium', dpr: [1, 1.5], idleFps: 30, propLights: true, environmentLighting: true, sparkles: true, shadows: 'contact', reflections: 'floor' },
  high: { tier: 'high', dpr: [1, 2], idleFps: 30, propLights: true, environmentLighting: true, sparkles: true, shadows: 'soft', reflections: 'mirror' },
};

/** Coarse device-capability guess. Cheap, synchronous, and never blocks render. */
export function detectQuality(): QualitySettings {
  if (typeof navigator === 'undefined') return SETTINGS.medium;
  const forced = new URLSearchParams(window.location.search).get('quality');
  if (forced === 'low' || forced === 'medium' || forced === 'high') return withOverrides(SETTINGS[forced]);
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const smallTouch = window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 768;
  if (cores <= 2 || memory <= 2 || smallTouch || isSoftwareRenderer()) return SETTINGS.low;
  if (cores >= 8 && memory >= 8) return SETTINGS.high;
  return SETTINGS.medium;
}

/** `?shadows=` and `?reflections=` let you profile one effect at a time. Ignored when invalid. */
function withOverrides(base: QualitySettings): QualitySettings {
  const params = new URLSearchParams(window.location.search);
  const shadows = params.get('shadows');
  const reflections = params.get('reflections');
  return {
    ...base,
    shadows: shadows === 'none' || shadows === 'contact' || shadows === 'soft' ? shadows : base.shadows,
    reflections: reflections === 'none' || reflections === 'floor' || reflections === 'mirror' ? reflections : base.reflections,
  };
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
