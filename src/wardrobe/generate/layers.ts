import { BASE_FLOOR, holdInside, TIGHT_EASE, TIGHT_OFFSET, type Ring } from './tight';

/** A height band over which cloth under another layer goes from loose (at `from`) to pressed to the body (at `to`). */
export interface PressZone {
  readonly from: number;
  readonly to: number;
}

/** Draw and cover order of each slot: a layer covers every layer of lower rank. A top that hangs out over the bottom ranks above it. */
export const LAYER_RANK: Readonly<Record<string, number>> = { base: 0, legwear: 0, top: 1, bottom: 2, dress: 2, outerwear: 4 };
const UNTUCKED_TOP = 3;
/** Under-layers whose hem hangs free below the layer over them (the rest are pressed or held through its hem). */
const HANGS_FREE = new Set(['top']);
/** Slots pressed onto the skin when covered. Trousers and leggings keep their own surface: pressing them sinks them into the base layer or the skin. */
const PRESSED = new Set(['top', 'dress']);
/** How far below a covering layer's hem a skirt finishes flaring back out, m. */
const FLARE_BELOW = 0.12;
/** A top's hem this close below a jacket's counts as covered by it, m. */
const SHORT_BAND = 0.08;
/** How far below the covering layer's hem held cloth eases back out, and how far inside its outline it is held, m. */
export const HOLD_EASE = 0.25;
export const HOLD_MARGIN = 0.006;

/** What the plan needs to know about one worn garment. */
export interface LayerInput {
  readonly slot: string;
  /** Tucked into the bottom worn with it (tops only). */
  readonly tucked: boolean;
  readonly hemY: number;
  readonly topY: number;
  readonly ring: () => Ring | null;
}

/** How one layer is shaped by the others worn with it. */
export interface LayerPlan {
  readonly rank: number;
  /** Closest to the skin this layer may be pressed, m. */
  readonly floor: number;
  readonly zones: readonly PressZone[];
  /** Outline the layer's flaring cloth is held inside. */
  readonly hold: Ring | null;
}

/**
 * Orders a stack of worn garments and says how each is pressed. The base layer is
 * always the innermost cloth (it takes the smallest floor); tops and dresses are
 * pressed under whatever covers them; trousers keep their surface and skirts are
 * held inside the outline of the jacket or top over them; a top hanging out only
 * a hand's width below a jacket is tucked in instead of showing as a dark band.
 */
export function planLayers(on: readonly LayerInput[]): LayerPlan[] {
  const outers = on.filter((f) => f.slot === 'outerwear');
  const hangsOut = (f: LayerInput): boolean => f.slot === 'top' && !f.tucked && !outers.some((o) => o.hemY > f.hemY - SHORT_BAND);
  const rank = (f: LayerInput): number => (f.slot === 'top' && hangsOut(f) ? UNTUCKED_TOP : (LAYER_RANK[f.slot] ?? 0));
  const bottoms = on.filter((f) => f.slot === 'bottom');
  return on.map((f) => {
    if (f.slot === 'base') return { rank: 0, floor: BASE_FLOOR, zones: [{ from: 10, to: 9 }], hold: null };
    const zones: PressZone[] = [];
    let hold: Ring | null = null;
    let holdHem = Infinity;
    for (const c of on) {
      if (c === f || rank(c) <= rank(f)) continue;
      zones.push(HANGS_FREE.has(f.slot) ? { from: c.hemY, to: c.hemY + TIGHT_EASE } : { from: c.hemY - FLARE_BELOW, to: c.hemY });
      if (c.hemY < holdHem) {
        holdHem = c.hemY;
        hold = c.ring();
      }
    }
    // A tucked top goes under the waistband: pressed from a hand above the bottom's top edge down.
    if (f.slot === 'top' && !hangsOut(f)) for (const b of bottoms) zones.push({ from: b.topY + TIGHT_EASE, to: b.topY });
    return { rank: rank(f), floor: TIGHT_OFFSET, zones: PRESSED.has(f.slot) ? zones : [], hold };
  });
}

/**
 * The positions of a garment part under a plan: its draped positions eased toward
 * `tight` (the same cloth pressed to the skin) inside each zone, and, for analytic
 * cloth (a skirt) that has no skin to be pressed to, held inside the plan's outline.
 */
export function layeredPositions(loose: Float32Array, tight: Float32Array | null, plan: LayerPlan, analytic: boolean): Float32Array {
  const out = Float32Array.from(loose);
  for (let i = 0; i < loose.length; i += 3) {
    if (tight && !analytic) {
      let k = 0;
      for (const z of plan.zones) {
        const w = Math.min(1, Math.max(0, (loose[i + 1]! - z.from) / (z.to - z.from)));
        k = Math.max(k, w * w * (3 - 2 * w));
      }
      for (let c = 0; c < 3; c++) out[i + c] = loose[i + c]! + (tight[i + c]! - loose[i + c]!) * k;
    }
    if (plan.hold && analytic) {
      const w = Math.min(1, Math.max(0, (out[i + 1]! - (plan.hold.y - HOLD_EASE)) / HOLD_EASE));
      if (w > 0) [out[i], out[i + 2]] = holdInside(plan.hold, out[i]!, out[i + 2]!, HOLD_MARGIN, w * w * (3 - 2 * w));
    }
  }
  return out;
}
