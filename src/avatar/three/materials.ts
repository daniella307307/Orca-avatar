import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/** Materials for accessories and props. The character's own materials come with her model. */
export interface PropMaterials {
  outfitDeep: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshStandardMaterial;
  gem: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  glow: THREE.MeshBasicMaterial;
  paper: THREE.MeshStandardMaterial;
}

const shade = (hex: string, amount: number) => new THREE.Color(hex).lerp(new THREE.Color(amount > 0 ? '#ffffff' : '#000000'), Math.abs(amount));

/** Rebuilt only when the outfit colour changes, and disposed after. */
export function usePropMaterials(outfitColor: string): PropMaterials {
  const materials = useMemo<PropMaterials>(
    () => ({
      outfitDeep: new THREE.MeshPhysicalMaterial({ color: shade(outfitColor, -0.45), roughness: 0.4, sheen: 0.6, sheenColor: shade(outfitColor, 0.2) }),
      gold: new THREE.MeshStandardMaterial({ color: '#e7bd68', metalness: 1, roughness: 0.22 }),
      gem: new THREE.MeshStandardMaterial({ color: '#b25bd6', emissive: '#7a2aa8', emissiveIntensity: 0.9, roughness: 0.1 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#1a0a1c', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.85 }),
      glow: new THREE.MeshBasicMaterial({ color: '#d9a7ff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
      paper: new THREE.MeshStandardMaterial({ color: '#f3e8dc', roughness: 0.9 }),
    }),
    [outfitColor],
  );
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  return materials;
}
