import type { BoneRole } from './body';
import { addRim, clipByField, levelY, MeshBuilder, offsetAlongNormals, smoothBoundary, smoothstep, vertexCount, type GarmentMesh } from './mesh';
import { sectionAt, type BodyModel } from './model';

/** Index of the first skin joint with one of these roles. */
const bone = (model: BodyModel, ...roles: BoneRole[]) => Math.max(0, model.body.bones.findIndex((b) => roles.includes(b.role)));

function finish(b: MeshBuilder, flipIfInward: (v: number) => number): GarmentMesh {
  // Orient: normals follow the surface's outward direction as given by `flipIfInward` (positive = outward).
  let score = 0;
  for (let v = 0; v < b.count; v++) score += flipIfInward(v);
  if (score < 0) {
    for (let t = 0; t < b.index.length; t += 3) [b.index[t + 1], b.index[t + 2]] = [b.index[t + 2]!, b.index[t + 1]!];
    // The normals were taken from the old winding: take them again so shading and winding agree.
    faceNormals(b, 1);
  }
  return b.build();
}

function faceNormals(b: MeshBuilder, sign: number): void {
  const n = new Float64Array(b.count * 3);
  for (let t = 0; t < b.index.length; t += 3) {
    const [i, j, k] = [b.index[t]!, b.index[t + 1]!, b.index[t + 2]!];
    const p = (v: number, c: number) => b.position[v * 3 + c]!;
    const e1 = [0, 1, 2].map((c) => p(j, c) - p(i, c));
    const e2 = [0, 1, 2].map((c) => p(k, c) - p(i, c));
    const f = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    for (const v of [i, j, k]) for (let c = 0; c < 3; c++) n[v * 3 + c]! += f[c]!;
  }
  for (let v = 0; v < b.count; v++) {
    const len = Math.hypot(n[v * 3]!, n[v * 3 + 1]!, n[v * 3 + 2]!) || 1;
    for (let c = 0; c < 3; c++) b.normal[v * 3 + c] = (sign * n[v * 3 + c]!) / len;
  }
}

/** A band around the neck: a short standing tube, widening a little at the top. */
function bandCollar(model: BodyModel, y0: number, y1: number, spread: number): GarmentMesh {
  const { landmarks: L } = model.body;
  const neck = sectionAt(model, (y0 + y1) / 2);
  const skin = [bone(model, 'neck'), bone(model, 'upperChest', 'chest')];
  const b = new MeshBuilder();
  const rows = 3, segs = 32;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rx = neck.rx + 0.012 + spread * t, rz = neck.rz + 0.012 + spread * t;
      b.vertex([rx * Math.sin(a), y0 + (y1 - y0) * t, neck.cz + rz * Math.cos(a) * L.front], [0, 0, 0], skin, [0.75 - 0.4 * t, 0.25 + 0.4 * t]);
    }
  }
  for (let r = 0; r < rows; r++) for (let s = 0; s < segs; s++) b.quad(r * segs + s, (r + 1) * segs + s, (r + 1) * segs + (s + 1) % segs, r * segs + (s + 1) % segs);
  faceNormals(b, 1);
  return finish(b, (v) => b.normal[v * 3]! * b.position[v * 3]! + b.normal[v * 3 + 2]! * (b.position[v * 3 + 2]! - neck.cz));
}

/** A flat wide collar lying over the shoulders: an annulus that drops a little as it goes out. */
function flatCollar(model: BodyModel, width: number, gap: number): GarmentMesh {
  const { landmarks: L } = model.body;
  const y = L.neckBaseY + 0.005;
  const neck = sectionAt(model, y);
  const skin = [bone(model, 'upperChest', 'chest'), bone(model, 'neck')];
  const b = new MeshBuilder();
  const rows = 4, segs = 40;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      // Leave the front open by `gap` so jackets can part.
      const side = Math.sin(a), front = Math.cos(a);
      const open = front > 0.6 ? smoothstep(0.6, 1, front) * gap : 0;
      const rx = neck.rx + 0.015 + width * t - open * 0, rz = neck.rz + 0.018 + width * 0.8 * t;
      const px = rx * side;
      const sag = -0.028 * t * t - (front > 0 ? 0.02 * t * front : 0);
      b.vertex([px, y + sag, neck.cz + rz * front * L.front], [0, 0, 0], skin, [0.8, 0.2]);
    }
  }
  for (let r = 0; r < rows; r++) for (let s = 0; s < segs; s++) b.quad(r * segs + s, (r + 1) * segs + s, (r + 1) * segs + (s + 1) % segs, r * segs + (s + 1) % segs);
  faceNormals(b, 1);
  return finish(b, (v) => b.normal[v * 3 + 1]!);
}

/**
 * A tailored notch collar: a stand that hugs the neck, folds over at its crest
 * and falls onto the shoulders, open at the front where the lapels begin.
 */
function fallCollar(model: BodyModel, open: number): GarmentMesh {
  const { landmarks: L } = model.body;
  const nb = L.neckBaseY;
  const neck = sectionAt(model, nb + 0.01);
  const skin = [bone(model, 'upperChest', 'chest'), bone(model, 'neck')];
  // Profile from the stand's top edge, over the fold, down to the fall's edge: [outward from the neck, height].
  const profile: [number, number][] = [[0.012, 0.032], [0.016, 0.04], [0.03, 0.036], [0.05, 0.02], [0.068, -0.004], [0.074, -0.016]];
  const gapAngle = Math.min(1.3, (open / 2 + 0.035) / Math.max(0.04, neck.rx));
  const segs = 36;
  const b = new MeshBuilder();
  for (let k = 0; k < profile.length; k++) {
    const [out, rise] = profile[k]!;
    for (let s = 0; s <= segs; s++) {
      // Angle measured from the front, sweeping the long way round the back.
      const a = gapAngle + (s / segs) * (Math.PI * 2 - 2 * gapAngle);
      // The fall drops a little more at the front ends, where it runs into the lapel.
      const frontness = Math.max(0, Math.cos(a));
      // At the back the stand is low, so the hair lies over the collar instead of through it.
      const backness = Math.max(0, -Math.cos(a));
      const y = nb + (rise > 0 ? rise * (1 - 0.65 * backness) : rise) - 0.014 * frontness * smoothstep(0.1, 1, k / (profile.length - 1));
      const rx = neck.rx + out, rz = neck.rz + out * 0.9;
      b.vertex([rx * Math.sin(a), y, neck.cz + rz * Math.cos(a) * L.front], [0, 0, 0], skin, [0.8 - 0.2 * (k / profile.length), 0.2 + 0.2 * (k / profile.length)]);
    }
  }
  const row = segs + 1;
  for (let k = 0; k < profile.length - 1; k++) for (let s = 0; s < segs; s++) b.quad(k * row + s, (k + 1) * row + s, (k + 1) * row + s + 1, k * row + s + 1);
  faceNormals(b, 1);
  return finish(b, (v) => b.normal[v * 3 + 1]!);
}

/**
 * Notch lapels, cut from the jacket's own surface so they follow it exactly
 * over the bust and stand a little proud of it: from the collar's end down to
 * the button point, widest at the chest, with a step (the notch) where lapel
 * meets collar.
 */
export function lapelPatch(model: BodyModel, core: GarmentMesh, open: number): GarmentMesh {
  const { landmarks: L } = model.body;
  const zc = model.body.bones.find((b) => b.role === 'spine')?.position[2] ?? 0;
  const yTop = L.neckBaseY - 0.004;
  const yBottom = levelY(L, 4.6);
  const n = vertexCount(core);
  const field = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const x = Math.abs(core.position[v * 3]!), y = core.position[v * 3 + 1]!;
    const z = (core.position[v * 3 + 2]! - zc) * L.front;
    const s = (yTop - y) / (yTop - yBottom);
    // Width of the lapel at depth s: opens quickly, notches at about a fifth of the way down, widest on the chest, narrows to the button.
    const notch = 0.016 * Math.exp(-(((s - 0.22) / 0.06) ** 2));
    const w = 0.012 + 0.048 * smoothstep(0, 0.4, s) * (1 - 0.6 * smoothstep(0.55, 1, s)) - notch;
    const inner = open / 2 + 0.002;
    const front = smoothstep(-0.01, 0.03, z);
    field[v] = Math.min(x - inner, inner + w - x, y - yBottom, yTop - y) + 0.5 * (1 - front);
  }
  const clipped = clipByField(core, field);
  if (vertexCount(clipped) === 0) return clipped;
  const lifted = offsetAlongNormals(clipped, () => 0.012);
  return addRim(smoothBoundary(lifted, 6), 0.003);
}

/**
 * A hood lying down: a cowl round the base of the neck (hidden under the hair)
 * flowing into a soft sack on the upper back, below the hair's lower edge so
 * the hair rests on it instead of piercing it.
 */
function hoodDown(model: BodyModel, stand: number): GarmentMesh {
  const { landmarks: L } = model.body;
  const nb = L.neckBaseY;
  const yTop = nb + 0.02, yBot = nb - 0.27;
  const skin = [bone(model, 'upperChest', 'chest'), bone(model, 'neck')];
  const rows = 12, segs = 28;
  const reach = 2.25; // radians either side of straight back
  // Smoothed cross-sections of the neck and upper back.
  const secs = Array.from({ length: rows + 1 }, (_, r) => sectionAt(model, Math.min(nb + 0.01, yTop + ((yBot - yTop) * r) / rows)));
  const avg = (f: (s: (typeof secs)[number]) => number) => secs.map((_, i) => (f(secs[Math.max(0, i - 1)]!) + 2 * f(secs[i]!) + f(secs[Math.min(rows, i + 1)]!)) / 4);
  const rxs = avg((s) => s.rx), rzs = avg((s) => s.rz), czs = avg((s) => s.cz);
  const b = new MeshBuilder();
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const y = yTop + (yBot - yTop) * t;
    // Offset from the back: a thin cowl at the top, the sack bulging a hand's width down, flush again at its foot.
    const sack = 0.055 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.08) / 0.92))) ** 0.8;
    const off = stand + 0.012 + sack + 0.03 * (1 - smoothstep(0, 0.35, t));
    for (let s = 0; s <= segs; s++) {
      const u = (s / segs - 0.5) * 2; // -1..1 across the back
      const a = Math.PI + u * reach;
      // The edges tuck in to the body; the back bulges fully.
      const lateral = Math.cos((Math.abs(u) * Math.PI) / 2) ** 1.3;
      const o = stand + (off - stand) * lateral;
      const rx = rxs[r]! + o, rz = rzs[r]! + o;
      b.vertex([rx * Math.sin(a), y, czs[r]! + rz * Math.cos(a) * L.front], [0, 0, 0], skin, [0.75 - 0.5 * (1 - t) * 0, 0.25]);
    }
  }
  for (let r = 0; r < rows; r++) for (let s = 0; s < segs; s++) b.quad(r * (segs + 1) + s, (r + 1) * (segs + 1) + s, (r + 1) * (segs + 1) + s + 1, r * (segs + 1) + s + 1);
  faceNormals(b, 1);
  return finish(b, (v) => b.normal[v * 3 + 2]! * -L.front + Math.abs(b.normal[v * 3]!) * 0.1);
}

export type TrimKind = 'band' | 'peter-pan' | 'notch' | 'hood';

export function buildTrim(model: BodyModel, kind: TrimKind, open: number, stand = 0.012): GarmentMesh {
  switch (kind) {
    case 'band':
      return bandCollar(model, model.body.landmarks.neckBaseY - 0.012, model.body.landmarks.neckBaseY + 0.035, 0.012);
    case 'peter-pan':
      return flatCollar(model, 0.05, open);
    case 'notch':
      return fallCollar(model, open);
    case 'hood':
      return hoodDown(model, stand);
  }
}
