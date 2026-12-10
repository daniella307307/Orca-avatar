import * as THREE from 'three';

/**
 * Reflections only need to look like her, not shade like her. Toon (MToon)
 * draws are the most expensive in the scene, so while a reflection pass runs,
 * registered models swap to plain unlit materials and drop their outlines.
 * Cost drops by roughly half per pass; the reflection is still clearly her.
 */
export interface LodHook {
  enter(): void;
  exit(): void;
}

const hooks = new Set<LodHook>();

export const reflectionLod = {
  register(hook: LodHook): () => void {
    hooks.add(hook);
    return () => void hooks.delete(hook);
  },
  enter: () => hooks.forEach((h) => h.enter()),
  exit: () => hooks.forEach((h) => h.exit()),
};

interface Lite {
  readonly material: THREE.Material;
  readonly source: THREE.Material & { color?: THREE.Color };
}

const hidden = new THREE.MeshBasicMaterial({ visible: false });

/** Unlit stand-ins for every material under `root`; outlines become invisible. */
export function liteSwap(root: THREE.Object3D): LodHook {
  const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const lites = new Map<THREE.Material, Lite>();
  const liteOf = (source: THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null; isOutline?: boolean }): THREE.Material => {
    if (source.isOutline) return hidden;
    let lite = lites.get(source);
    if (!lite) {
      const material = new THREE.MeshBasicMaterial({
        map: source.map ?? null,
        side: source.side,
        transparent: source.transparent,
        alphaTest: source.alphaTest,
      });
      lites.set(source, (lite = { material, source }));
    }
    // Unlit, so lift it to stand in for the toon lighting she would be wearing.
    if (source.color) (lite.material as THREE.MeshBasicMaterial).color.copy(source.color).multiplyScalar(1.7);
    return lite.material;
  };
  return {
    enter() {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        originals.set(mesh, mesh.material);
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(liteOf) : liteOf(mesh.material);
      });
    },
    exit() {
      originals.forEach((material, mesh) => (mesh.material = material));
      originals.clear();
    },
  };
}
