import type { BoneRole } from './body';
import { addRim, levelY, MeshBuilder, smoothstep, type GarmentMesh } from './mesh';
import { sectionAt, type BodyModel } from './model';
import type { SkirtLength, SkirtRecipe } from './recipe';

function hemY(model: BodyModel, length: SkirtLength): number {
  const L = model.body.landmarks;
  switch (length) {
    case 'mini':
      return L.crotchY - 0.13;
    case 'midi':
      return L.kneeY - 0.13;
    case 'maxi':
      return L.ankleY + 0.1;
    case 'floor':
      return L.floorY + 0.025;
  }
}

const ROWS_PER_TIER = 12;
const TIER_LIP = 0.03;

/** Averages face normals into vertex normals, pointing away from the skirt's centre line. */
function shadeNormals(b: MeshBuilder, axisZ: number): void {
  const n = new Float64Array(b.count * 3);
  for (let t = 0; t < b.index.length; t += 3) {
    const [i, j, k] = [b.index[t]!, b.index[t + 1]!, b.index[t + 2]!];
    const p = (v: number, c: number) => b.position[v * 3 + c]!;
    const e1 = [p(j, 0) - p(i, 0), p(j, 1) - p(i, 1), p(j, 2) - p(i, 2)];
    const e2 = [p(k, 0) - p(i, 0), p(k, 1) - p(i, 1), p(k, 2) - p(i, 2)];
    const f = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    for (const v of [i, j, k]) for (let c = 0; c < 3; c++) n[v * 3 + c]! += f[c]!;
  }
  let outward = 0;
  for (let v = 0; v < b.count; v++) outward += n[v * 3]! * b.position[v * 3]! + n[v * 3 + 2]! * (b.position[v * 3 + 2]! - axisZ);
  const sign = outward < 0 ? -1 : 1;
  // Faces must wind counter-clockwise seen from outside, or the back-face outline pass paints over the cloth.
  if (sign < 0) for (let t = 0; t < b.index.length; t += 3) [b.index[t + 1], b.index[t + 2]] = [b.index[t + 2]!, b.index[t + 1]!];
  for (let v = 0; v < b.count; v++) {
    const len = Math.hypot(n[v * 3]!, n[v * 3 + 1]!, n[v * 3 + 2]!) || 1;
    for (let c = 0; c < 3; c++) b.normal[v * 3 + c] = (sign * n[v * 3 + c]!) / len;
  }
}

/**
 * A flared skirt tube hung from the waist. It is not cut from the body, so
 * its skin weights are authored: hips at the waist, sliding onto the thigh of
 * the nearer side as it falls (never the shin, so a long skirt does not trail
 * out behind a bent knee), so the hem swings with the walk. Cloth cannot collide, so a forward-swinging leg can push through a
 * narrow skirt: keep `flare` generous on long skirts.
 */
export interface SkirtOptions {
  /** Hem height in metres, instead of the recipe's length keyword. */
  readonly hemY?: number;
  /** Width in radians of an opening left down the front (a coat's front panel). */
  readonly gap?: number;
  /** Extra standoff from the body in metres: a coat panel must clear the jacket body above it. */
  readonly inflate?: number;
  /** The waist edge sinks just inside a bodice worn with it, so no ledge shows where the skirt starts. */
  readonly tuck?: boolean;
}

/** How far inside the bodice's skin-side surface a tucked skirt's waist edge starts, m. */
const TUCK = 0.02;

export function buildSkirt(model: BodyModel, r: SkirtRecipe, opts: SkirtOptions = {}): GarmentMesh {
  const { body } = model;
  const L = body.landmarks;
  const bone = (...roles: BoneRole[]) => Math.max(0, body.bones.findIndex((b) => roles.includes(b.role)));
  const idx = { hips: bone('hips'), upL: bone('leftUpperLeg'), upR: bone('rightUpperLeg') };

  const topY = levelY(L, r.waist);
  const bottomY = opts.hemY ?? hemY(model, r.length);
  const tiers = Math.max(1, r.tiers);
  const rows = ROWS_PER_TIER * tiers;
  // Enough segments for every pleat to have two readable faces and a crease.
  const segments = Math.max(64, r.pleats * 8);

  // Body radius at each row down to the crotch, never narrowing below the widest point above it, so the cloth always clears the hips.
  // The skin's cross-section is jumpy (it is read from a thin band of vertices), so smooth it before using it.
  // Rows bunch up near the waist, where the cloth leaves the hips and the profile changes fastest.
  const heights = Array.from({ length: rows + 1 }, (_, i) => topY + (bottomY - topY) * (i / rows) ** 1.45);
  const raw = heights.map((y) => sectionAt(model, Math.max(y, L.crotchY)));
  let widest = { rx: 0, rz: 0 };
  const hips = raw.map((s) => {
    widest = { rx: Math.max(widest.rx, s.rx), rz: Math.max(widest.rz, s.rz) };
    return { cz: s.cz, ...widest };
  });
  const smooth = (v: number[]) => v.map((_, i) => ((v[Math.max(0, i - 1)] ?? 0) + 2 * (v[i] ?? 0) + (v[Math.min(v.length - 1, i + 1)] ?? 0)) / 4);
  const rxS = smooth(smooth(hips.map((h) => h.rx))), rzS = smooth(smooth(hips.map((h) => h.rz))), czS = smooth(smooth(hips.map((h) => h.cz)));
  const hip = { rx: rxS[rxS.length - 1]!, rz: rzS[rzS.length - 1]!, cz: czS[czS.length - 1]! };
  // Below the crotch the cloth stops following the legs and the seat: it falls, and the longer it is the more the seat's depth relaxes toward the legs.
  const reach = Math.max(0.001, L.crotchY - bottomY);
  const depthKeep = 1 - 0.45 * Math.min(1, reach / 0.8);
  const clearance = (i: number) => 0.011 + 0.011 * Math.min(1, (i / rows) * 4) + (opts.inflate ?? 0) - (opts.tuck ? TUCK * (1 - Math.min(1, (i / rows) * 8)) : 0);
  const clear = heights.map((y, i) => {
    const u = Math.min(1, Math.max(0, (L.crotchY - y) / reach));
    const fall = u * u * (3 - 2 * u);
    return { rx: rxS[i]! + clearance(i), rz: rzS[i]! + clearance(i) + (hip.rz * depthKeep - rzS[i]!) * fall * (y < L.crotchY ? 1 : 0), cz: czS[i]! + (hip.cz - czS[i]!) * fall };
  });

  const b = new MeshBuilder();
  const ringStart: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = (heights[row]! - topY) / (bottomY - topY || 1);
    const tier = Math.min(tiers - 1, Math.floor((row - 1e-6) / ROWS_PER_TIER));
    const tierT = tiers > 1 ? (row - tier * ROWS_PER_TIER) / ROWS_PER_TIER : 0;
    const c = clear[row]!;
    // Hangs from the hips: the cloth leaves the waist almost straight down, opens through the middle and falls vertically at the hem.
    const hang = t * t * (3 - 2 * t);
    const spread = 0.008 + r.flare * 0.85 * (0.45 * t + 0.55 * hang) + (tiers > 1 ? TIER_LIP * tierT * tierT : 0);
    // Pressed pleats open up from the hip.
    const pleatAmp = r.pleats > 0 ? r.pleatDepth * smoothstep(0, 0.4, t) : 0;
    ringStart.push(b.count);

    for (let s = 0; s < segments; s++) {
      const theta = (s / segments) * Math.PI * 2;
      // A triangle wave: each pleat is two flat faces meeting at a crease on the outside and one on the inside.
      const phase = r.pleats > 0 ? (theta * r.pleats) / (Math.PI * 2) : 0;
      const wave = r.pleats > 0 ? Math.abs((phase % 1 + 1) % 1 - 0.5) * 2 : 0;
      // The hem is not a ruler line: every pleat lifts or drops it a little, more toward the hem.
      const hemWobble = r.pleats > 0 ? -0.004 * Math.sin(phase * Math.PI * 2 + 0.7) * t * t : 0;
      const y = heights[row]! + hemWobble;
      const ring = pleatAmp * (wave - 0.5);
      // The hips are boxier than an ellipse: near the waist the section is squared off so a snug skirt clears the hip corners.
      const squareness = 1 - smoothstep(0, 0.4, t);
      const sn = Math.sin(theta), cs = Math.cos(theta);
      const pw = 1 / (1 + 0.4 * squareness);
      const px = (c.rx + spread + ring) * Math.sign(sn) * Math.abs(sn) ** pw;
      const pz = c.cz + (c.rz + spread + ring) * Math.sign(cs) * Math.abs(cs) ** pw * L.front;
      // Weights: hips at the waist. Lower down the cloth follows the thigh of the nearer side, never the shin (cloth hangs, it does not bend at the knee), and the nearer-side blend is wide so the front and back panels average both legs instead of being torn between them.
      const legInf = Math.min(1, Math.max(0, (L.hipJointY - y) / (L.hipJointY - L.kneeY)));
      const settle = 1 - 0.4 * smoothstep(L.kneeY, L.floorY, y);
      const share = 0.62 * smoothstep(0, 1, legInf) * settle;
      const reach = (c.rx + spread) * 0.9;
      const right = smoothstep(-reach, reach, px);
      const influences: [number, number][] = [
        [idx.hips, 1 - share],
        [idx.upL, share * (1 - right)],
        [idx.upR, share * right],
      ];
      const top = influences.filter(([, w]) => w > 1e-4).sort((p, q) => q[1] - p[1]).slice(0, 4);
      const sum = top.reduce((a, [, w]) => a + w, 0);
      b.vertex([px, y, pz], [0, 0, 0], top.map(([i]) => i), top.map(([, w]) => w / sum));
    }
  }
  for (let row = 0; row < rows; row++) {
    const a = ringStart[row]!, c = ringStart[row + 1]!;
    for (let s = 0; s < segments; s++) {
      const s1 = (s + 1) % segments;
      if (opts.gap) {
        const mid = ((s + 0.5) / segments) * Math.PI * 2;
        if (Math.min(mid, Math.PI * 2 - mid) < opts.gap / 2) continue;
      }
      b.quad(a + s, c + s, c + s1, a + s1);
    }
  }
  shadeNormals(b, clear[0]!.cz);
  return addRim(b.build(), 0.004);
}
