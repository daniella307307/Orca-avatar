import type { BodyGeometry } from './body';
import type { GarmentMesh } from './mesh';
import { vertexCount } from './mesh';

/** Distance from the skin the compressed layer under a jacket keeps, in metres. */
export const TIGHT_OFFSET = 0.005;
/** Layer floors: no pressed cloth sits closer to the skin than its layer allows, so the base stays innermost and nothing sinks into the skin. */
export const BASE_FLOOR = 0.002;
/** How far above an outer layer's hem the cloth under it finishes easing from loose to tight, m. */
export const TIGHT_EASE = 0.05;
/** The least an outer layer stands off the skin, so it always clears a compressed inner layer. */
export const OUTER_MIN_OFFSET = 0.022;

const CELL = 0.02;
const HIT = 0.016;
const STEP = 0.008;
const FAR_REACH = 0.2;
const NEAREST = 0.12;

/** Spatial hash of the body's vertices, for "which skin is under this point". */
export interface SkinIndex {
  readonly body: BodyGeometry;
  readonly cells: Map<number, number[]>;
}

const cellKey = (i: number, j: number, k: number): number => (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512);

export function indexSkin(body: BodyGeometry): SkinIndex {
  const cells = new Map<number, number[]>();
  for (let v = 0; v < body.position.length / 3; v++) {
    const k = cellKey(Math.floor(body.position[v * 3]! / CELL), Math.floor(body.position[v * 3 + 1]! / CELL), Math.floor(body.position[v * 3 + 2]! / CELL));
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(v);
  }
  return { body, cells };
}

/**
 * Height of a point above the skin, measured along the skin's own normal at the
 * body vertex found by walking from the point against `normal`. `null` when no
 * skin faces it within `reach` (skirts far from the legs, props).
 */
export function heightAboveSkin(skin: SkinIndex, p: readonly [number, number, number], normal: readonly [number, number, number], reach = 0.08, facing = 0.4): { height: number; vertex: number } | null {
  const { body, cells } = skin;
  for (let t = 0; t <= reach; t += STEP) {
    const qx = p[0] - normal[0] * t, qy = p[1] - normal[1] * t, qz = p[2] - normal[2] * t;
    const ci = Math.floor(qx / CELL), cj = Math.floor(qy / CELL), ck = Math.floor(qz / CELL);
    let best = -1;
    let bestD = HIT * HIT;
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++)
        for (let k = ck - 1; k <= ck + 1; k++) {
          const list = cells.get(cellKey(i, j, k));
          if (!list) continue;
          for (const b of list) {
            const dx = body.position[b * 3]! - qx, dy = body.position[b * 3 + 1]! - qy, dz = body.position[b * 3 + 2]! - qz;
            const d = dx * dx + dy * dy + dz * dz;
            if (d >= bestD) continue;
            if (body.normal[b * 3]! * normal[0] + body.normal[b * 3 + 1]! * normal[1] + body.normal[b * 3 + 2]! * normal[2] < facing) continue;
            bestD = d;
            best = b;
          }
        }
    if (best >= 0) {
      const h = (p[0] - body.position[best * 3]!) * body.normal[best * 3]! + (p[1] - body.position[best * 3 + 1]!) * body.normal[best * 3 + 1]! + (p[2] - body.position[best * 3 + 2]!) * body.normal[best * 3 + 2]!;
      return { height: h, vertex: best };
    }
  }
  return null;
}

/** The closest skin to a point whatever way it faces, for cloth no walk along its normal reaches. */
function nearestSkin(skin: SkinIndex, p: readonly [number, number, number]): { height: number; vertex: number; toward: true } | null {
  const { body, cells } = skin;
  const ci = Math.floor(p[0] / CELL), cj = Math.floor(p[1] / CELL), ck = Math.floor(p[2] / CELL);
  let best = -1;
  let bestD = NEAREST * NEAREST;
  for (let i = ci - 6; i <= ci + 6; i++)
    for (let j = cj - 6; j <= cj + 6; j++)
      for (let k = ck - 6; k <= ck + 6; k++) {
        const list = cells.get(cellKey(i, j, k));
        if (!list) continue;
        for (const b of list) {
          const dx = body.position[b * 3]! - p[0], dy = body.position[b * 3 + 1]! - p[1], dz = body.position[b * 3 + 2]! - p[2];
          const d = dx * dx + dy * dy + dz * dz;
          if (d < bestD) { bestD = d; best = b; }
        }
      }
  return best < 0 ? null : { height: Math.sqrt(bestD), vertex: best, toward: true };
}

/**
 * Where a garment's vertices sit when it is worn under another layer: the same
 * cloth pressed down to `TIGHT_OFFSET` above the skin, with no drape bridging and no
 * looseness. Each vertex keeps its place along the body and only gives up height,
 * so the shape is the garment's own, flattened. Pure, deterministic, and computed
 * from the finished mesh, so it works for every garment shape and never needs
 * the generator to track a second surface.
 */
export function tightPositions(skin: SkinIndex, mesh: GarmentMesh, offset = TIGHT_OFFSET): Float32Array {
  const out = Float32Array.from(mesh.position);
  const n = vertexCount(mesh);
  for (let v = 0; v < n; v++) {
    const p: [number, number, number] = [mesh.position[v * 3]!, mesh.position[v * 3 + 1]!, mesh.position[v * 3 + 2]!];
    const nrm: [number, number, number] = [mesh.normal[v * 3]!, mesh.normal[v * 3 + 1]!, mesh.normal[v * 3 + 2]!];
    // Cloth hanging from one convexity to the next (a blouse from the bust over the lower belly) stands far off the skin: look further and accept a looser match.
    const hit = heightAboveSkin(skin, p, nrm) ?? heightAboveSkin(skin, p, nrm, FAR_REACH, 0.25) ?? nearestSkin(skin, p);
    if (!hit || hit.height <= offset) continue;
    const drop = hit.height - offset;
    const b = hit.vertex;
    if ('toward' in hit) {
      // No facing skin was found, so slide straight toward the nearest skin point rather than along a normal that may point elsewhere.
      const k = offset / hit.height;
      for (let c = 0; c < 3; c++) out[v * 3 + c] = skin.body.position[b * 3 + c]! + (p[c]! - skin.body.position[b * 3 + c]!) * k;
      continue;
    }
    for (let c = 0; c < 3; c++) out[v * 3 + c]! -= skin.body.normal[b * 3 + c]! * drop;
  }
  return out;
}

/** The horizontal outline of a garment's lowest band: how far it reaches from its own centre in each direction. */
export interface Ring {
  readonly cx: number;
  readonly cz: number;
  /** Reach per angle bin, `Infinity` where the cloth has an opening. */
  readonly reach: Float32Array;
  /** Height of the band's lower edge. */
  readonly y: number;
}

const BINS = 48;
const binOf = (dx: number, dz: number): number => Math.min(BINS - 1, Math.floor(((Math.atan2(dx, dz) + Math.PI) / (2 * Math.PI)) * BINS));
/** The outline's reach in a direction, interpolated between bin centres; `Infinity` beside an opening. */
function reachAt(ring: Ring, dx: number, dz: number): number {
  const f = ((Math.atan2(dx, dz) + Math.PI) / (2 * Math.PI)) * BINS - 0.5;
  const lo = Math.floor(f), t = f - lo;
  const a = ring.reach[((lo % BINS) + BINS) % BINS]!, b = ring.reach[(((lo + 1) % BINS) + BINS) % BINS]!;
  return a + (b - a) * t;
}

/** The outline of the cloth in the band `[y, y + height]` (a jacket's hem), for cloth under it to be held inside. */
export function ringOf(positions: Float32Array, y: number, height = 0.12): Ring | null {
  const pts: number[] = [];
  let sx = 0, sz = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const py = positions[i + 1]!;
    if (py < y - 1e-4 || py > y + height) continue;
    pts.push(positions[i]!, positions[i + 2]!);
    sx += positions[i]!;
    sz += positions[i + 2]!;
  }
  if (pts.length < 12) return null;
  const n = pts.length / 2;
  const cx = sx / n, cz = sz / n;
  const reach = new Float32Array(BINS).fill(Infinity);
  const seen = new Float32Array(BINS);
  for (let i = 0; i < pts.length; i += 2) {
    const dx = pts[i]! - cx, dz = pts[i + 1]! - cz;
    const b = binOf(dx, dz);
    seen[b] = Math.max(seen[b]!, Math.hypot(dx, dz));
  }
  // A bin the cloth never reaches is an opening; a bin its neighbours both reach is only sparse, so it takes the lesser of the two.
  for (let b = 0; b < BINS; b++) {
    const lo = seen[(b + BINS - 1) % BINS]!, hi = seen[(b + 1) % BINS]!;
    reach[b] = seen[b]! > 0 ? seen[b]! : lo > 0 && hi > 0 ? Math.min(lo, hi) : Infinity;
  }
  // Blur the outline (never across an opening) so a held skirt follows a smooth curve instead of 48 steps.
  for (let pass = 0; pass < 3; pass++) {
    const prev = Float32Array.from(reach);
    for (let b = 0; b < BINS; b++) {
      const lo = prev[(b + BINS - 1) % BINS]!, me = prev[b]!, hi = prev[(b + 1) % BINS]!;
      if (Number.isFinite(lo) && Number.isFinite(me) && Number.isFinite(hi)) reach[b] = (lo + 2 * me + hi) / 4;
    }
  }
  return { cx, cz, reach, y };
}

/** Pulls a point toward the ring's centre until it is inside the outline by `margin`; unchanged where the outline is open. */
export function holdInside(ring: Ring, x: number, z: number, margin: number, weight: number): [number, number] {
  const dx = x - ring.cx, dz = z - ring.cz;
  const r = Math.hypot(dx, dz);
  const cap = reachAt(ring, dx, dz) - margin;
  if (!(r > cap) || cap <= 0) return [x, z];
  const k = (cap + (r - cap) * (1 - weight)) / r;
  return [ring.cx + dx * k, ring.cz + dz * k];
}
