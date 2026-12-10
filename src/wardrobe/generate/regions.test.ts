import { BODY_REGIONS } from '../types';
import { makeBody, type BodyGeometry, type BoneInfo } from './body';
import { classifyTriangles, NO_REGION, regionFor, regionIndex } from './regions';
import { loadStandInBody } from './testing/standIn';

/** A stick figure: one vertex ring per bone at known heights, every vertex fully weighted to one bone. */
function stickBody() {
  const bones: BoneInfo[] = [
    { role: 'hips', position: [0, 1.0, 0] },
    { role: 'spine', position: [0, 1.06, 0] },
    { role: 'chest', position: [0, 1.17, 0] },
    { role: 'upperChest', position: [0, 1.3, 0] },
    { role: 'neck', position: [0, 1.42, 0] },
    { role: 'leftShoulder', position: [-0.02, 1.39, 0] },
    { role: 'leftUpperArm', position: [-0.1, 1.38, 0] },
    { role: 'leftLowerArm', position: [-0.3, 1.38, 0] },
    { role: 'leftHand', position: [-0.5, 1.38, 0] },
    { role: 'leftUpperLeg', position: [-0.08, 0.97, 0] },
    { role: 'leftLowerLeg', position: [-0.06, 0.58, 0] },
    { role: 'leftFoot', position: [-0.05, 0.14, 0] },
    { role: 'leftToes', position: [-0.05, 0.07, 0.08] },
    { role: 'head', position: [0, 1.5, 0] },
  ];
  // [bone, y, x] per sample point; each becomes a small triangle.
  const samples: [number, number, number][] = [
    [0, 0.98, 0], [0, 1.02, 0], [1, 1.1, 0], [2, 1.15, 0], [2, 1.25, 0], [3, 1.28, 0], [3, 1.38, 0],
    [4, 1.45, 0], [5, 1.39, -0.05], [6, 1.38, -0.2], [7, 1.38, -0.4], [8, 1.38, -0.55],
    [9, 0.8, -0.08], [9, 0.58, -0.06], [10, 0.57, -0.06], [10, 0.4, -0.05], [11, 0.1, -0.05], [12, 0.05, -0.05], [13, 1.55, 0],
  ];
  const position: number[] = [];
  const skinIndex: number[] = [];
  const index: number[] = [];
  samples.forEach(([bone, y, x], i) => {
    for (const [dx, dy] of [[0, 0], [0.01, 0], [0, 0.01]] as const) {
      position.push(x + dx, y + dy, 0);
      skinIndex.push(bone, 0, 0, 0);
    }
    index.push(i * 3, i * 3 + 1, i * 3 + 2);
  });
  const n = position.length / 3;
  const g: BodyGeometry = {
    position: Float32Array.from(position),
    normal: new Float32Array(n * 3),
    skinIndex: Uint16Array.from(skinIndex),
    skinWeight: Float32Array.from(Array.from({ length: n }, () => [1, 0, 0, 0]).flat()),
    index: Uint32Array.from(index),
    bones,
  };
  return { body: makeBody(g), samples };
}

describe('regionFor', () => {
  it('splits the trunk by height and the legs around the knee', () => {
    const { body } = stickBody();
    const L = body.landmarks;
    expect(regionFor('hips', L.crotchY + 0.02, L)).toBe('hips');
    expect(regionFor('spine', L.waistY + 0.03, L)).toBe('belly');
    expect(regionFor('chest', L.underBustY + 0.03, L)).toBe('chest');
    expect(regionFor('upperChest', L.armpitY + 0.1, L)).toBe('shoulders');
    expect(regionFor('leftUpperLeg', L.kneeY + 0.2, L)).toBe('thighs');
    expect(regionFor('leftUpperLeg', L.kneeY + 0.02, L)).toBe('knees');
    expect(regionFor('leftLowerLeg', L.kneeY - 0.02, L)).toBe('knees');
    expect(regionFor('leftLowerLeg', L.kneeY - 0.2, L)).toBe('calves');
    expect(regionFor('head', 1.6, L)).toBeNull();
  });
});

describe('classifyTriangles on a stick figure', () => {
  it('assigns the expected region to each sample', () => {
    const { body, samples } = stickBody();
    const classes = classifyTriangles(body, body.landmarks);
    const named = Array.from(classes, (c) => (c === NO_REGION ? 'none' : BODY_REGIONS[c]));
    const expected = ['hips', 'hips', 'belly', 'belly', 'chest', 'chest', 'shoulders', 'neck', 'shoulders', 'upper-arms', 'forearms', 'hands', 'thighs', 'knees', 'knees', 'calves', 'feet', 'feet', 'none'];
    expect(samples).toHaveLength(expected.length);
    expect(named).toEqual(expected);
  });
});

describe('classifyTriangles on the stand-in body', () => {
  const body = loadStandInBody();
  const classes = classifyTriangles(body, body.landmarks);
  const centroid = (t: number, axis: 0 | 1 | 2) => (body.position[body.index[t * 3]! * 3 + axis]! + body.position[body.index[t * 3 + 1]! * 3 + axis]! + body.position[body.index[t * 3 + 2]! * 3 + axis]!) / 3;

  it('uses every region, and almost every triangle belongs to one', () => {
    const counts = new Map<number, number>();
    for (const c of classes) counts.set(c, (counts.get(c) ?? 0) + 1);
    for (const r of BODY_REGIONS) expect(counts.get(regionIndex(r)) ?? 0, r).toBeGreaterThan(40);
    expect((counts.get(NO_REGION) ?? 0) / classes.length).toBeLessThan(0.05);
  });

  it('keeps regions in their anatomical height bands', () => {
    const L = body.landmarks;
    const band = (region: (typeof BODY_REGIONS)[number]) => {
      const ys: number[] = [];
      for (let t = 0; t < classes.length; t++) if (classes[t] === regionIndex(region)) ys.push(centroid(t, 1));
      ys.sort((a, b) => a - b);
      return { lo: ys[Math.floor(ys.length * 0.05)]!, hi: ys[Math.floor(ys.length * 0.95)]! };
    };
    expect(band('feet').hi).toBeLessThan(L.ankleY + 0.1);
    expect(band('calves').hi).toBeLessThan(L.kneeY + 0.01);
    expect(band('calves').lo).toBeLessThan(L.ankleY + 0.25);
    expect(band('thighs').lo).toBeGreaterThan(L.kneeY - 0.01);
    expect(band('thighs').hi).toBeLessThan(L.hipJointY + 0.12);
    expect(band('hips').hi).toBeLessThan(L.waistY + 0.04);
    expect(band('belly').lo).toBeGreaterThan(L.waistY - 0.05);
    expect(band('chest').lo).toBeGreaterThan(L.underBustY - 0.05);
    expect(band('neck').lo).toBeGreaterThan(L.armpitY);
  });

  it('puts arm regions on the correct side of the elbow and wrist', () => {
    const L = body.landmarks;
    const xs = (region: (typeof BODY_REGIONS)[number]) => {
      const out: number[] = [];
      for (let t = 0; t < classes.length; t++) if (classes[t] === regionIndex(region)) out.push(Math.abs(centroid(t, 0)));
      return out.sort((a, b) => a - b);
    };
    const upper = xs('upper-arms');
    const fore = xs('forearms');
    const hands = xs('hands');
    expect(upper[Math.floor(upper.length * 0.5)]!).toBeLessThan(L.elbowX);
    expect(fore[Math.floor(fore.length * 0.5)]!).toBeGreaterThan(L.elbowX - 0.02);
    expect(fore[Math.floor(fore.length * 0.5)]!).toBeLessThan(L.wristX);
    expect(hands[Math.floor(hands.length * 0.5)]!).toBeGreaterThan(L.wristX - 0.02);
  });
});
