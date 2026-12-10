import { CAMERA_LIMITS, CAMERA_PRESET_IDS, CAMERA_PRESETS, fovForAspect, useCameraDirector } from './camera';

const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, i) => v - (b[i] ?? 0)));

describe('camera presets', () => {
  it('offers every view the brief asks for', () => {
    expect(CAMERA_PRESET_IDS).toEqual(['front', 'three-quarter', 'side', 'back', 'face', 'shoes', 'runway-follow']);
  });

  it('keeps every preset inside the orbit limits, above the floor and inside the room', () => {
    for (const [id, p] of Object.entries(CAMERA_PRESETS)) {
      const d = distance(p.position, p.target);
      expect(d, id).toBeGreaterThanOrEqual(CAMERA_LIMITS.minDistance);
      expect(d, id).toBeLessThanOrEqual(CAMERA_LIMITS.maxDistance);
      expect(p.position[1], id).toBeGreaterThan(0.2);
      const polar = Math.acos((p.position[1] - p.target[1]) / d);
      expect(polar, id).toBeGreaterThanOrEqual(CAMERA_LIMITS.minPolar);
      expect(polar, id).toBeLessThanOrEqual(CAMERA_LIMITS.maxPolar);
    }
  });

  it('only the follow preset tracks her', () => {
    const following = Object.entries(CAMERA_PRESETS).filter(([, p]) => p.follow).map(([id]) => id);
    expect(following).toEqual(['runway-follow']);
  });
});

describe('fovForAspect', () => {
  it('leaves wide views alone and widens narrow ones, within a cap', () => {
    expect(fovForAspect(34, 1.8)).toBe(34);
    expect(fovForAspect(34, 1.5)).toBe(34);
    const phone = fovForAspect(34, 0.6);
    expect(phone).toBeGreaterThan(34);
    expect(phone).toBeLessThan(90);
    expect(fovForAspect(34, 0.01)).toBeLessThan(100);
    expect(fovForAspect(34, 0)).toBe(34);
  });
});

describe('camera director store', () => {
  it('starts at the front and numbers each nudge so one press applies once', () => {
    expect(useCameraDirector.getState().preset).toBe('front');
    useCameraDirector.getState().setPreset('side');
    expect(useCameraDirector.getState().preset).toBe('side');
    useCameraDirector.getState().nudge('zoom', 1);
    const first = useCameraDirector.getState().command;
    useCameraDirector.getState().nudge('zoom', 1);
    expect(useCameraDirector.getState().command?.id).toBe((first?.id ?? 0) + 1);
  });
});
