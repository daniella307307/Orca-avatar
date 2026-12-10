import { SLOTS, type Outfit, type SlotId } from '../../../wardrobe/types';

let cached: Outfit | null | undefined;

/**
 * Dev-only `?outfit=<url-encoded JSON Outfit>` override, so scripts can
 * screenshot any outfit without touching the closet. Always null in
 * production builds.
 */
export function devOutfitOverride(): Outfit | null {
  if (!import.meta.env.DEV) return null;
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const raw = new URLSearchParams(window.location.search).get('outfit');
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed === 'object' && parsed !== null) {
      const out: Partial<Record<SlotId, { item: `${string}/${string}`; variant: string }>> = {};
      for (const slot of SLOTS) {
        const w = (parsed as Record<string, unknown>)[slot] as { item?: unknown; variant?: unknown } | undefined;
        if (w && typeof w.item === 'string' && typeof w.variant === 'string') out[slot] = { item: w.item as `${string}/${string}`, variant: w.variant };
      }
      cached = out;
    }
  } catch {
    cached = null;
  }
  return cached;
}
