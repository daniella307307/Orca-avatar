import * as THREE from 'three';
import { box } from '../../three/geometry';
import { useDisposable } from '../../three/useDisposable';
import { mergedShape } from './merged';
import type { Palette } from '../palettes';
import { gradientTexture, type WorldMaterials } from './materials';

/** All skirting and crown pieces baked into one mesh. */
const mouldingGeometry = (list: readonly (readonly [number, number, number, number, number, number])[]) =>
  mergedShape(`mouldings:${list.join('|')}`, list.map(([w, h, d, x, y, z]) => ({ geometry: box(w, h, d), position: [x, y, z] as const })));

export const ROOM = { width: 9.2, backZ: -4.2, frontZ: 7, height: 4.2 } as const;

/** A large gradient dome so nothing outside the room is ever empty or black. */
export function SkyDome({ palette }: { palette: Palette }) {
  const map = useDisposable(() => gradientTexture([[0, palette.sky.bottom], [0.45, palette.sky.mid], [1, palette.sky.top]]), [palette]);
  const material = useDisposable(() => new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false }), [map]);
  return (
    <mesh material={material} renderOrder={-10}>
      <sphereGeometry args={[40, 24, 16]} />
    </mesh>
  );
}

/**
 * Four walls, a plank floor and a baseboard. The camera lives inside, so the
 * front wall only shows when you orbit round behind her.
 */
export function RoomShell({ materials: m, palette }: { materials: WorldMaterials; palette: Palette }) {
  const { width, backZ, frontZ, height } = ROOM;
  const depth = frontZ - backZ;
  const midZ = (frontZ + backZ) / 2;
  const half = width / 2;
  // [w, h, d, x, y, z]: baseboards along three walls, a crown moulding above them.
  const mouldings: [number, number, number, number, number, number][] = [
    [width, 0.14, 0.04, 0, 0.07, backZ + 0.02],
    [0.04, 0.14, depth, -half + 0.02, 0.07, midZ],
    [0.04, 0.14, depth, half - 0.02, 0.07, midZ],
    [width, 0.12, 0.08, 0, height - 0.06, backZ + 0.04],
    [0.08, 0.12, depth, -half + 0.04, height - 0.06, midZ],
    [0.08, 0.12, depth, half - 0.04, height - 0.06, midZ],
  ];
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, midZ]} material={m.floor} receiveShadow>
        <planeGeometry args={[width, depth]} />
      </mesh>
      <mesh position={[0, height / 2, backZ]} material={m.wall} receiveShadow>
        <planeGeometry args={[width, height]} />
      </mesh>
      <mesh position={[0, height / 2, frontZ]} rotation={[0, Math.PI, 0]} material={m.wall}>
        <planeGeometry args={[width, height]} />
      </mesh>
      <mesh position={[-half, height / 2, midZ]} rotation={[0, Math.PI / 2, 0]} material={m.wall} receiveShadow>
        <planeGeometry args={[depth, height]} />
      </mesh>
      <mesh position={[half, height / 2, midZ]} rotation={[0, -Math.PI / 2, 0]} material={m.wall} receiveShadow>
        <planeGeometry args={[depth, height]} />
      </mesh>
      {/* baseboards and a crown moulding */}
      <mesh geometry={mouldingGeometry(mouldings)} material={m.trim} />
      <SkyDome palette={palette} />
    </group>
  );
}
