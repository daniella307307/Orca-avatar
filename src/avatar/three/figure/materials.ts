import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { AvatarLook } from '../../customization/catalog';

export interface MuseMaterials {
  skin: THREE.MeshStandardMaterial;
  outfit: THREE.MeshPhysicalMaterial;
  outfitDeep: THREE.MeshPhysicalMaterial;
  hair: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshStandardMaterial;
  gem: THREE.MeshStandardMaterial;
  patent: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  lips: THREE.MeshPhysicalMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  iris: THREE.MeshStandardMaterial;
  ink: THREE.MeshStandardMaterial;
  blush: THREE.MeshBasicMaterial;
  glass: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshBasicMaterial;
  paper: THREE.MeshStandardMaterial;
}

const shade = (hex: string, amount: number) => new THREE.Color(hex).lerp(new THREE.Color(amount > 0 ? '#ffffff' : '#000000'), Math.abs(amount));

/** Materials for one look. Rebuilt only when a colour changes, and disposed after. */
export function useMuseMaterials(look: Pick<AvatarLook, 'skinTone' | 'outfitColor' | 'hairColor'>): MuseMaterials {
  const { skinTone, outfitColor, hairColor } = look;
  const materials = useMemo<MuseMaterials>(
    () => ({
      skin: new THREE.MeshStandardMaterial({ color: skinTone, roughness: 0.52, metalness: 0 }),
      outfit: new THREE.MeshPhysicalMaterial({
        color: outfitColor,
        roughness: 0.48,
        sheen: 1,
        sheenRoughness: 0.35,
        sheenColor: shade(outfitColor, 0.45),
        side: THREE.DoubleSide,
      }),
      outfitDeep: new THREE.MeshPhysicalMaterial({ color: shade(outfitColor, -0.45), roughness: 0.4, sheen: 0.6, sheenColor: shade(outfitColor, 0.2) }),
      hair: new THREE.MeshPhysicalMaterial({
        color: hairColor,
        roughness: 0.38,
        sheen: 1,
        sheenRoughness: 0.25,
        sheenColor: shade(hairColor, 0.35),
        side: THREE.DoubleSide,
      }),
      gold: new THREE.MeshStandardMaterial({ color: '#e7bd68', metalness: 1, roughness: 0.22 }),
      gem: new THREE.MeshStandardMaterial({ color: '#b25bd6', emissive: '#7a2aa8', emissiveIntensity: 0.9, roughness: 0.1 }),
      patent: new THREE.MeshStandardMaterial({ color: '#0e0a0f', roughness: 0.12, metalness: 0.2 }),
      white: new THREE.MeshStandardMaterial({ color: '#f4eef3', roughness: 0.6 }),
      lips: new THREE.MeshPhysicalMaterial({ color: '#8c1f4b', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 }),
      eyeWhite: new THREE.MeshStandardMaterial({ color: '#fbf6f4', roughness: 0.3 }),
      iris: new THREE.MeshStandardMaterial({ color: '#3b1638', emissive: '#2a0d29', emissiveIntensity: 0.4, roughness: 0.15 }),
      ink: new THREE.MeshStandardMaterial({ color: '#0b070b', roughness: 0.6 }),
      blush: new THREE.MeshBasicMaterial({ color: '#ff6f9a', transparent: true, opacity: 0.28, depthWrite: false }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#1a0a1c', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.85 }),
      glow: new THREE.MeshBasicMaterial({ color: '#d9a7ff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
      paper: new THREE.MeshStandardMaterial({ color: '#f3e8dc', roughness: 0.9 }),
    }),
    [skinTone, outfitColor, hairColor],
  );
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  return materials;
}
