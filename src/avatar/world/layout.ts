/**
 * Where things sit in the atelier. Pure numbers, shared by the scene (what is
 * drawn) and the runway show (where she walks), so the two cannot drift apart.
 * She faces +Z; the audience camera sits in front at +Z.
 */
export type Point = readonly [x: number, z: number];

export const RUNWAY = {
  /** Platform top, in metres. The figure stands on it. */
  height: 0.1,
  stemHalfWidth: 0.8,
  backZ: -2.4,
  endZ: 2.2,
  tBarHalfWidth: 1.7,
  tBarDepth: 0.7,
  /** Where she stands between shows. */
  mark: [0, 0] as Point,
  /** What she walks: from her mark to the end of the catwalk. */
  path: [
    [0, 0],
    [0, 2.15],
  ] as readonly Point[],
} as const;

/** Outline of the T-shaped platform, clockwise from the back-left corner. */
export const RUNWAY_OUTLINE: readonly Point[] = [
  [-RUNWAY.stemHalfWidth, RUNWAY.backZ],
  [RUNWAY.stemHalfWidth, RUNWAY.backZ],
  [RUNWAY.stemHalfWidth, RUNWAY.endZ],
  [RUNWAY.tBarHalfWidth, RUNWAY.endZ],
  [RUNWAY.tBarHalfWidth, RUNWAY.endZ + RUNWAY.tBarDepth],
  [-RUNWAY.tBarHalfWidth, RUNWAY.endZ + RUNWAY.tBarDepth],
  [-RUNWAY.tBarHalfWidth, RUNWAY.endZ],
  [-RUNWAY.stemHalfWidth, RUNWAY.endZ],
];

/** The outline as consecutive edges, wrapping round to the first point. */
export const RUNWAY_EDGES: readonly (readonly [Point, Point])[] = RUNWAY_OUTLINE.map((p, i) => [p, RUNWAY_OUTLINE[(i + 1) % RUNWAY_OUTLINE.length] ?? p] as const);
