import * as THREE from 'three';
import { cylinder, torus } from '../../three/geometry';
import { useDisposable } from '../../three/useDisposable';
import type { SceneProps } from '../environments';
import { Constellation, StarField } from './kit';
import { glow, useWorldMaterials } from './materials';
import { Lamp, Plant, StarOrb, Vanity } from './props';
import { RoomShell, SkyDome } from './Room';

function RugRing({ palette }: Pick<SceneProps, 'palette'>) {
  const m = useWorldMaterials(palette);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]} material={m.rug} receiveShadow>
        <circleGeometry args={[1.25, 64]} />
      </mesh>
      <mesh geometry={torus(1.25, 0.014, 48)} material={m.metal} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} />
    </group>
  );
}

/** Moonlit lavender loft: a soft periwinkle night in an arched window. */
export function LoftScene({ palette, onOpenWardrobe }: SceneProps) {
  const m = useWorldMaterials(palette);
  const night = useDisposable(() => new THREE.MeshBasicMaterial({ color: palette.sky.top }), [palette]);
  return (
    <group>
      <RoomShell materials={m} palette={palette} />
      <mesh position={[0, 1.4, -4.17]} material={night}>
        <planeGeometry args={[3, 2.8]} />
      </mesh>
      <mesh position={[0, 2.8, -4.17]} material={night}>
        <circleGeometry args={[1.5, 48, 0, Math.PI]} />
      </mesh>
      <Constellation position={[0, 2.2, -4.12]} scale={0.95} color="#ffffff" />
      <RugRing palette={palette} />
      <StarOrb position={[1.6, 0, -0.9]} palette={palette} />
      <Lamp position={[-2.1, 0, -1.6]} palette={palette} />
      <Plant position={[-1.7, 0, 0.4]} palette={palette} />
      <Vanity position={[2.4, 0, 0.6]} rotationY={-0.5} onOpen={onOpenWardrobe} palette={palette} />
    </group>
  );
}

/** Lilac studio: a curved cyclorama with a pink halo. */
export function StudioScene({ palette, onOpenWardrobe }: SceneProps) {
  const m = useWorldMaterials(palette);
  const wall = useDisposable(() => new THREE.MeshStandardMaterial({ color: palette.wall, roughness: 0.95, side: THREE.DoubleSide }), [palette]);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={m.floor} receiveShadow>
        <circleGeometry args={[7, 64]} />
      </mesh>
      <mesh position={[0, 2.5, -0.5]} material={wall}>
        <cylinderGeometry args={[3.9, 3.9, 5, 48, 1, true, 0.9, Math.PI * 2 - 1.8]} />
      </mesh>
      <mesh position={[0, 0.04, 0]} material={m.lacquerWhite} receiveShadow>
        <cylinderGeometry args={[1.0, 1.05, 0.08, 48]} />
      </mesh>
      <mesh geometry={torus(1.6, 0.03, 64)} material={m.glow} position={[0, 1.4, -3.2]} />
      <Constellation position={[1.9, 2.5, -2.9]} scale={0.7} color="#ffffff" />
      <StarOrb position={[1.6, 0, -0.9]} palette={palette} />
      <Plant position={[-1.7, 0, 0.4]} palette={palette} />
      <Vanity position={[2.4, 0, 0.6]} rotationY={-0.5} onOpen={onOpenWardrobe} palette={palette} />
    </group>
  );
}

/** Pastel twilight terrace: open sky, a low balustrade and a pearly moon. */
export function TerraceScene({ palette, onOpenWardrobe }: SceneProps) {
  const m = useWorldMaterials(palette);
  const moon = useDisposable(() => glow('#fff8ff'), []);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={m.floor} receiveShadow>
        <circleGeometry args={[6, 64]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} material={m.rug}>
        <circleGeometry args={[1.25, 64]} />
      </mesh>
      <SkyDome palette={palette} />
      <StarField color="#ffffff" />
      <mesh position={[2.6, 3.8, -10]} material={moon}>
        <sphereGeometry args={[0.75, 32, 32]} />
      </mesh>
      <Constellation position={[-1.8, 2.6, -4]} scale={1.4} color="#ffffff" />
      {Array.from({ length: 9 }, (_, i) => {
        const a = Math.PI + (i / 8) * Math.PI;
        return <mesh key={i} geometry={cylinder(0.05, 0.06, 0.8, 12)} material={m.metal} position={[Math.cos(a) * 3.2, 0.4, Math.sin(a) * 3.2 * 0.6 - 0.8]} />;
      })}
      <StarOrb position={[1.6, 0, -0.9]} palette={palette} />
      <Lamp position={[-2.4, 0, -0.9]} palette={palette} />
      <Plant position={[-1.7, 0, 0.4]} palette={palette} />
      <Vanity position={[2.4, 0, 0.6]} rotationY={-0.5} onOpen={onOpenWardrobe} palette={palette} />
    </group>
  );
}
