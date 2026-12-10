import * as THREE from 'three';
import { applyTints, slotOf, tintFactor } from './tint';

describe('material tinting', () => {
  it('recognises VRoid material names and leaves eyes and face details alone', () => {
    expect(slotOf('F00_002_02_Body_00_SKIN')).toBe('skin');
    expect(slotOf('F00_000_00_Face_00_SKIN (Outline)')).toBe('skin');
    expect(slotOf('F00_000_Hair_00_HAIR_02')).toBe('hair');
    expect(slotOf('F00_000_HairBack_00_HAIR')).toBe('hair');
    expect(slotOf('F00_002_01_Onepice_01_CLOTH')).toBe('outfit');
    expect(slotOf('F00_002_01_Shoes_01_CLOTH')).toBe('shoes');
    expect(slotOf('F00_000_00_EyeIris_00_EYE')).toBeNull();
    expect(slotOf('F00_000_00_FaceBrow_00_FACE')).toBeNull();
  });

  it('maps a texture average onto the target colour', () => {
    const average = new THREE.Color(0.9, 0.8, 0.7);
    const target = new THREE.Color(0.3, 0.2, 0.1);
    const result = average.clone().multiply(tintFactor(target, average));
    expect(result.r).toBeCloseTo(0.3);
    expect(result.g).toBeCloseTo(0.2);
    expect(result.b).toBeCloseTo(0.1);
  });

  it('is idempotent: re-tinting starts from the original colour', () => {
    const material = new THREE.MeshBasicMaterial({ color: '#ffffff', name: 'Body_00_SKIN' });
    const root = new THREE.Mesh(new THREE.BufferGeometry(), material);
    const tints = { skin: '#8a5638', hair: '#000000', outfit: '#000000', shoes: '#000000' };
    applyTints(root, tints);
    const first = material.color.clone();
    applyTints(root, { ...tints, skin: '#f2d4c2' });
    applyTints(root, tints);
    expect(material.color.equals(first)).toBe(true);
  });
});
