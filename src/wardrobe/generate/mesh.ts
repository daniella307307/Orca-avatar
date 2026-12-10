import type { BodyGeometry, Landmarks } from './body';
import { LEVEL_MAX } from './recipe';

/**
 * A garment as plain skinned geometry. `skinIndex` points into the same joint
 * list as the body it was cut from, so the renderer can bind it to the VRM's
 * skeleton directly and it deforms exactly like skin.
 */
export interface GarmentMesh {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly skinIndex: Uint16Array;
  readonly skinWeight: Float32Array;
  readonly index: Uint32Array;
  /** Pattern coordinates in metres, two per vertex (see `patternCoords`); attached once the garment is finished. */
  readonly uv?: Float32Array;
}

export const vertexCount = (m: GarmentMesh): number => m.position.length / 3;

/** Growable skinned mesh. */
export class MeshBuilder {
  position: number[] = [];
  normal: number[] = [];
  skinIndex: number[] = [];
  skinWeight: number[] = [];
  index: number[] = [];

  get count(): number {
    return this.position.length / 3;
  }

  vertex(p: readonly number[], n: readonly number[], si: readonly number[], sw: readonly number[]): number {
    this.position.push(p[0]!, p[1]!, p[2]!);
    this.normal.push(n[0]!, n[1]!, n[2]!);
    this.skinIndex.push(si[0] ?? 0, si[1] ?? 0, si[2] ?? 0, si[3] ?? 0);
    this.skinWeight.push(sw[0] ?? 0, sw[1] ?? 0, sw[2] ?? 0, sw[3] ?? 0);
    return this.count - 1;
  }

  /** Copies vertex `v` of `m`. */
  copy(m: GarmentMesh, v: number): number {
    return this.vertex(
      [m.position[v * 3]!, m.position[v * 3 + 1]!, m.position[v * 3 + 2]!],
      [m.normal[v * 3]!, m.normal[v * 3 + 1]!, m.normal[v * 3 + 2]!],
      Array.from(m.skinIndex.subarray(v * 4, v * 4 + 4)),
      Array.from(m.skinWeight.subarray(v * 4, v * 4 + 4)),
    );
  }

  tri(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  build(): GarmentMesh {
    return {
      position: Float32Array.from(this.position),
      normal: Float32Array.from(this.normal),
      skinIndex: Uint16Array.from(this.skinIndex),
      skinWeight: Float32Array.from(this.skinWeight),
      index: Uint32Array.from(this.index),
    };
  }
}

/**
 * Copies the chosen triangles of the body into a garment mesh, merging
 * vertices that share a position (UV seams) and averaging their normals, so
 * the offset surface cannot split open along a seam.
 */
export function weldTriangles(g: BodyGeometry, triangles: readonly number[]): GarmentMesh {
  const out = new MeshBuilder();
  const remap = new Map<number, number>();
  const byPosition = new Map<string, number>();
  const normals: number[] = [];
  const q = (x: number) => Math.round(x * 20000);
  const vertexFor = (v: number): number => {
    const known = remap.get(v);
    if (known !== undefined) return known;
    const px = g.position[v * 3]!, py = g.position[v * 3 + 1]!, pz = g.position[v * 3 + 2]!;
    const key = `${q(px)},${q(py)},${q(pz)}`;
    let id = byPosition.get(key);
    if (id === undefined) {
      id = out.vertex([px, py, pz], [0, 0, 0], Array.from(g.skinIndex.subarray(v * 4, v * 4 + 4)), Array.from(g.skinWeight.subarray(v * 4, v * 4 + 4)));
      byPosition.set(key, id);
      normals.push(0, 0, 0);
    }
    for (let c = 0; c < 3; c++) normals[id * 3 + c]! += g.normal[v * 3 + c]!;
    remap.set(v, id);
    return id;
  };
  for (const t of triangles) {
    const a = vertexFor(g.index[t * 3]!), b = vertexFor(g.index[t * 3 + 1]!), c = vertexFor(g.index[t * 3 + 2]!);
    if (a !== b && b !== c && a !== c) out.tri(a, b, c);
  }
  for (let v = 0; v < out.count; v++) {
    const len = Math.hypot(normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!) || 1;
    for (let c = 0; c < 3; c++) out.normal[v * 3 + c] = normals[v * 3 + c]! / len;
  }
  return out.build();
}

/** Blends two skin bindings into one, keeping the four heaviest influences. */
export function mixSkin(a: GarmentMesh, va: number, b: GarmentMesh, vb: number, t: number): { index: number[]; weight: number[] } {
  const acc = new Map<number, number>();
  for (let k = 0; k < 4; k++) {
    const wa = a.skinWeight[va * 4 + k]! * (1 - t);
    if (wa > 0) acc.set(a.skinIndex[va * 4 + k]!, (acc.get(a.skinIndex[va * 4 + k]!) ?? 0) + wa);
    const wb = b.skinWeight[vb * 4 + k]! * t;
    if (wb > 0) acc.set(b.skinIndex[vb * 4 + k]!, (acc.get(b.skinIndex[vb * 4 + k]!) ?? 0) + wb);
  }
  const top = [...acc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
  return { index: top.map(([i]) => i), weight: top.map(([, w]) => w / sum) };
}

/**
 * Keeps the part of the mesh where `field >= 0`, cutting triangles exactly on
 * the zero line (positions, normals and skin weights are interpolated). Vertices
 * left unused are dropped.
 */
export function clipByField(m: GarmentMesh, field: ArrayLike<number>): GarmentMesh {
  const out = new MeshBuilder();
  const kept = new Map<number, number>();
  const cut = new Map<string, number>();
  const keep = (v: number): number => {
    let id = kept.get(v);
    if (id === undefined) {
      id = out.copy(m, v);
      kept.set(v, id);
    }
    return id;
  };
  /** The vertex where edge (a inside, b outside) crosses zero. */
  const crossing = (a: number, b: number): number => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    let id = cut.get(key);
    if (id === undefined) {
      const fa = field[a]!, fb = field[b]!;
      // t runs from a to b, so the same point comes out of either direction.
      const t = fa / (fa - fb);
      const p = [0, 1, 2].map((c) => m.position[a * 3 + c]! * (1 - t) + m.position[b * 3 + c]! * t);
      const n = [0, 1, 2].map((c) => m.normal[a * 3 + c]! * (1 - t) + m.normal[b * 3 + c]! * t);
      const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      const skin = mixSkin(m, a, m, b, t);
      id = out.vertex(p, [n[0]! / len, n[1]! / len, n[2]! / len], skin.index, skin.weight);
      cut.set(key, id);
    }
    return id;
  };
  for (let t = 0; t < m.index.length; t += 3) {
    const v = [m.index[t]!, m.index[t + 1]!, m.index[t + 2]!] as const;
    const inside = v.map((x) => field[x]! >= 0);
    const n = inside.filter(Boolean).length;
    if (n === 3) out.tri(keep(v[0]), keep(v[1]), keep(v[2]));
    else if (n === 1) {
      const i = inside.indexOf(true);
      const a = v[i]!, b = v[(i + 1) % 3]!, c = v[(i + 2) % 3]!;
      out.tri(keep(a), crossing(a, b), crossing(a, c));
    } else if (n === 2) {
      const o = inside.indexOf(false);
      const a = v[o]!, b = v[(o + 1) % 3]!, c = v[(o + 2) % 3]!; // a outside; b, c inside
      const ab = crossing(b, a), ac = crossing(c, a);
      out.tri(keep(b), keep(c), ac);
      out.tri(keep(b), ac, ab);
    }
  }
  return out.build();
}

/** Moves every vertex along its normal by `amount(v)` metres. */
export function offsetAlongNormals(m: GarmentMesh, amount: (v: number) => number): GarmentMesh {
  const position = Float32Array.from(m.position);
  for (let v = 0; v < vertexCount(m); v++) {
    const d = amount(v);
    for (let c = 0; c < 3; c++) position[v * 3 + c]! += m.normal[v * 3 + c]! * d;
  }
  return { ...m, position };
}

/** Area-weighted vertex normals of a triangle mesh, the whole sheet flipped if it disagrees with `reference` overall. */
export function recomputeNormals(m: GarmentMesh, reference: Float32Array = m.normal): Float32Array {
  const n = new Float64Array(vertexCount(m) * 3);
  for (let t = 0; t < m.index.length; t += 3) {
    const [i, j, k] = [m.index[t]!, m.index[t + 1]!, m.index[t + 2]!];
    const p = (v: number, c: number) => m.position[v * 3 + c]!;
    const e1 = [p(j, 0) - p(i, 0), p(j, 1) - p(i, 1), p(j, 2) - p(i, 2)];
    const e2 = [p(k, 0) - p(i, 0), p(k, 1) - p(i, 1), p(k, 2) - p(i, 2)];
    const f = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    for (const v of [i, j, k]) for (let c = 0; c < 3; c++) n[v * 3 + c]! += f[c]!;
  }
  // The winding is consistent over the whole sheet, so the orientation is decided once, not per vertex:
  // a strongly bridged crease can turn a vertex's true normal well past 90 degrees from the old one.
  let agree = 0;
  for (let v = 0; v < n.length / 3; v++) agree += n[v * 3]! * reference[v * 3]! + n[v * 3 + 1]! * reference[v * 3 + 1]! + n[v * 3 + 2]! * reference[v * 3 + 2]!;
  const flip = agree < 0 ? -1 : 1;
  const out = new Float32Array(n.length);
  for (let v = 0; v < n.length / 3; v++) {
    const len = Math.hypot(n[v * 3]!, n[v * 3 + 1]!, n[v * 3 + 2]!);
    if (len < 1e-12) {
      for (let c = 0; c < 3; c++) out[v * 3 + c] = reference[v * 3 + c]!;
      continue;
    }
    for (let c = 0; c < 3; c++) out[v * 3 + c] = (flip * n[v * 3 + c]!) / len;
  }
  return out;
}

/**
 * Evens out the cut edges of a garment: every vertex on an open boundary moves
 * toward the midpoint of its two boundary neighbours, a few times. Clipped body
 * triangles and per-vertex normal offsets leave hems and necklines saw-toothed;
 * this turns them into the clean curves a tailor would cut. Interior vertices
 * within a ring of the edge follow at half strength so the cloth does not tear
 * away from its own edge.
 */
export function smoothBoundary(m: GarmentMesh, iterations: number, strength = 0.5): GarmentMesh {
  const count = new Map<string, { a: number; b: number; n: number }>();
  for (let t = 0; t < m.index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = m.index[t + k]!, b = m.index[t + ((k + 1) % 3)]!;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const e = count.get(key);
      if (e) e.n++;
      else count.set(key, { a, b, n: 1 });
    }
  }
  const nextTo = new Map<number, number[]>();
  const ring1 = new Map<number, number[]>();
  for (const e of count.values()) {
    if (e.n !== 1) continue;
    (nextTo.get(e.a) ?? nextTo.set(e.a, []).get(e.a)!).push(e.b);
    (nextTo.get(e.b) ?? nextTo.set(e.b, []).get(e.b)!).push(e.a);
  }
  if (nextTo.size === 0 || iterations <= 0) return m;
  // Interior vertices one edge from the boundary, with the boundary vertices they touch.
  for (const e of count.values()) {
    if (e.n === 1) continue;
    for (const [i, j] of [[e.a, e.b], [e.b, e.a]] as const) {
      if (!nextTo.has(i) && nextTo.has(j)) (ring1.get(i) ?? ring1.set(i, []).get(i)!).push(j);
    }
  }
  let position = Float32Array.from(m.position);
  for (let it = 0; it < iterations; it++) {
    const next = Float32Array.from(position);
    for (const [v, nb] of nextTo) {
      if (nb.length !== 2) continue; // corners where loops meet stay put
      for (let c = 0; c < 3; c++) next[v * 3 + c] = position[v * 3 + c]! + ((position[nb[0]! * 3 + c]! + position[nb[1]! * 3 + c]!) / 2 - position[v * 3 + c]!) * strength;
    }
    for (const [v, nb] of ring1) {
      // Follow the average displacement of the boundary vertices this one touches.
      for (let c = 0; c < 3; c++) {
        let d = 0;
        for (const u of nb) d += next[u * 3 + c]! - position[u * 3 + c]!;
        next[v * 3 + c] = position[v * 3 + c]! + (d / nb.length) * 0.5;
      }
    }
    position = next;
  }
  const moved = { ...m, position };
  return { ...moved, normal: recomputeNormals(moved, m.normal) };
}

/**
 * Lets cloth span concavities instead of shrink-wrapping them. Each vertex may
 * only move OUT along its own normal (never in, so the cloth can never sink into
 * what it was offset from), toward the average of its neighbours: convex skin
 * stays where it is, while the under-bust crease, the cleavage and the gluteal
 * cleft fill in like fabric stretched across them. `maxLift` caps how far cloth
 * may stand off the original surface. Iterated like a diffusion, so `iterations`
 * sets how wide a gap can be bridged; `reach` (metres, 0 for off) swaps the one-ring
 * neighbourhood for everything within that distance on the same sheet, so loose
 * cloth can span a whole bust in a few passes. Cut edges move only along their normals,
 * so hems and necklines stay crisp. Pure and deterministic.
 */
export function relaxOutward(m: GarmentMesh, iterations: number, maxLift: number, strength = 0.6, reach = 0, gain = 1): GarmentMesh {
  const n = vertexCount(m);
  if (iterations <= 0 || n === 0) return m;
  const { start, adj } = reach > 0 ? neighboursWithin(m, reach) : ringNeighbours(m);

  const p0 = m.position, n0 = m.normal;
  let lift = new Float32Array(n);
  let next = new Float32Array(n);
  for (let it = 0; it < iterations; it++) {
    for (let v = 0; v < n; v++) {
      const from = start[v]!, to = start[v + 1]!;
      if (to === from) {
        next[v] = lift[v]!;
        continue;
      }
      let ax = 0, ay = 0, az = 0;
      for (let k = from; k < to; k++) {
        const u = adj[k]!;
        ax += p0[u * 3]! + n0[u * 3]! * lift[u]!;
        ay += p0[u * 3 + 1]! + n0[u * 3 + 1]! * lift[u]!;
        az += p0[u * 3 + 2]! + n0[u * 3 + 2]! * lift[u]!;
      }
      const inv = 1 / (to - from);
      const want = (ax * inv - p0[v * 3]!) * n0[v * 3]! + (ay * inv - p0[v * 3 + 1]!) * n0[v * 3 + 1]! + (az * inv - p0[v * 3 + 2]!) * n0[v * 3 + 2]!;
      const goal = Math.min(maxLift, Math.max(0, want * gain));
      next[v] = lift[v]! + (goal - lift[v]!) * strength;
    }
    [lift, next] = [next, lift];
  }
  const position = Float32Array.from(p0);
  for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) position[v * 3 + c]! += n0[v * 3 + c]! * lift[v]!;
  const moved = { ...m, position };
  return { ...moved, normal: recomputeNormals(moved, m.normal) };
}

/** Neighbour lists in CSR form: `adj[start[v]..start[v+1]]` are the vertices sharing an edge with `v`. */
function ringNeighbours(m: GarmentMesh): { start: Uint32Array; adj: Uint32Array } {
  const n = vertexCount(m);
  const start = new Uint32Array(n + 1);
  const seen = new Set<number>();
  const pairs: number[] = [];
  const link = (a: number, b: number) => {
    const key = a < b ? a * n + b : b * n + a;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push(a, b);
    start[a + 1]!++;
    start[b + 1]!++;
  };
  for (let t = 0; t < m.index.length; t += 3) {
    link(m.index[t]!, m.index[t + 1]!);
    link(m.index[t + 1]!, m.index[t + 2]!);
    link(m.index[t + 2]!, m.index[t]!);
  }
  for (let v = 0; v < n; v++) start[v + 1]! += start[v]!;
  const fill = start.slice(0, n);
  const adj = new Uint32Array(pairs.length);
  for (let k = 0; k < pairs.length; k += 2) {
    adj[fill[pairs[k]!]!++] = pairs[k + 1]!;
    adj[fill[pairs[k + 1]!]!++] = pairs[k]!;
  }
  return { start, adj };
}

/**
 * Neighbours by distance: every other vertex within `reach` metres that faces
 * roughly the same way (so the far side of an arm, or the other leg, is not
 * mistaken for the same sheet of cloth).
 */
function neighboursWithin(m: GarmentMesh, reach: number): { start: Uint32Array; adj: Uint32Array } {
  const n = vertexCount(m);
  const cell = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (Math.floor(x / reach) + 512) * 1048576 + (Math.floor(y / reach) + 512) * 1024 + (Math.floor(z / reach) + 512);
  for (let v = 0; v < n; v++) {
    const k = key(m.position[v * 3]!, m.position[v * 3 + 1]!, m.position[v * 3 + 2]!);
    (cell.get(k) ?? cell.set(k, []).get(k)!).push(v);
  }
  const start = new Uint32Array(n + 1);
  let lists = new Uint32Array(Math.max(1024, n * 24));
  let used = 0;
  const r2 = reach * reach;
  for (let v = 0; v < n; v++) {
    const x = m.position[v * 3]!, y = m.position[v * 3 + 1]!, z = m.position[v * 3 + 2]!;
    const cx = Math.floor(x / reach), cy = Math.floor(y / reach), cz = Math.floor(z / reach);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = cell.get((cx + dx + 512) * 1048576 + (cy + dy + 512) * 1024 + (cz + dz + 512));
          if (!bucket) continue;
          for (const u of bucket) {
            if (u === v) continue;
            const ex = m.position[u * 3]! - x, ey = m.position[u * 3 + 1]! - y, ez = m.position[u * 3 + 2]! - z;
            if (ex * ex + ey * ey + ez * ez > r2) continue;
            if (m.normal[u * 3]! * m.normal[v * 3]! + m.normal[u * 3 + 1]! * m.normal[v * 3 + 1]! + m.normal[u * 3 + 2]! * m.normal[v * 3 + 2]! < 0.25) continue;
            if (used === lists.length) {
              const grown = new Uint32Array(lists.length * 2);
              grown.set(lists);
              lists = grown;
            }
            lists[used++] = u;
          }
        }
    start[v + 1] = used;
  }
  return { start, adj: lists.subarray(0, used) };
}

/**
 * Gives open edges thickness: a strip folds from each boundary edge back under
 * the cloth, so a hem or cuff reads as fabric with a rolled edge instead of a
 * paper-thin sheet.
 */
export function addRim(m: GarmentMesh, thickness: number): GarmentMesh {
  const edges = new Map<string, { a: number; b: number; count: number }>();
  for (let t = 0; t < m.index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = m.index[t + k]!, b = m.index[t + ((k + 1) % 3)]!;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const e = edges.get(key);
      if (e) e.count++;
      else edges.set(key, { a, b, count: 1 });
    }
  }
  const out = new MeshBuilder();
  for (let v = 0; v < vertexCount(m); v++) out.copy(m, v);
  out.index = Array.from(m.index);
  const inner = new Map<number, number>();
  const innerOf = (v: number): number => {
    let id = inner.get(v);
    if (id === undefined) {
      const p = [0, 1, 2].map((c) => m.position[v * 3 + c]! - m.normal[v * 3 + c]! * thickness);
      id = out.vertex(p, [m.normal[v * 3]!, m.normal[v * 3 + 1]!, m.normal[v * 3 + 2]!], Array.from(m.skinIndex.subarray(v * 4, v * 4 + 4)), Array.from(m.skinWeight.subarray(v * 4, v * 4 + 4)));
      inner.set(v, id);
    }
    return id;
  };
  for (const e of edges.values()) if (e.count === 1) out.quad(e.a, e.b, innerOf(e.b), innerOf(e.a));
  return out.build();
}

/** Concatenates meshes into one. */
export function mergeMeshes(parts: readonly GarmentMesh[]): GarmentMesh {
  const out = new MeshBuilder();
  for (const m of parts) {
    const base = out.count;
    for (let v = 0; v < vertexCount(m); v++) out.copy(m, v);
    for (const i of m.index) out.index.push(base + i);
  }
  return out.build();
}

/** Vertices a mesh actually uses, in order, as a set of indices. */
export const usedVertexCount = (m: GarmentMesh): number => new Set(m.index).size;

// ---------------------------------------------------------------------------
// Fields and levels

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height in metres of a level (see `Level`): piecewise linear through the landmarks, extended past both ends. */
export function levelY(L: Landmarks, level: number): number {
  const stops = [L.floorY, L.ankleY, L.kneeY, L.crotchY, L.waistY, L.underBustY, L.armpitY, L.neckBaseY];
  const l = Math.min(Math.max(level, 0), LEVEL_MAX);
  const i = Math.min(Math.floor(l), stops.length - 2);
  return stops[i]! + (stops[i + 1]! - stops[i]!) * (l - i);
}
