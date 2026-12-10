import * as THREE from 'three';
import { quality } from '../../three/Stage';
import { box, cached } from '../../three/geometry';
import { mergedShape } from './merged';
import { useDisposable } from '../../three/useDisposable';
import type { Palette } from '../palettes';
import { RUNWAY, RUNWAY_EDGES, RUNWAY_OUTLINE } from '../layout';
import { lacquer, glow, type WorldMaterials } from './materials';
import { ReflectiveMesh } from './Reflection';

/** The T-shaped platform as one extruded solid, so it is one draw call and one shadow caster. */
const platformGeometry = () =>
  cached('runway:platform', () => {
    // Shape space is (x, -z); rotateX(-90deg) then maps it onto the floor plane.
    const shape = new THREE.Shape(RUNWAY_OUTLINE.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: RUNWAY.height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  });

/** Flat top in shape space. The mesh is rotated, not the geometry, because reflectors read the mesh's orientation. */
const topGeometry = () =>
  cached('runway:top', () => new THREE.ShapeGeometry(new THREE.Shape(RUNWAY_OUTLINE.map(([x, z]) => new THREE.Vector2(x, -z)))));

/** Glowing LED strips tracing the platform's top edge, as one mesh. The back edge hides behind the curtain. */
const stripGeometry = () =>
  mergedShape(
    'runway:strips',
    RUNWAY_EDGES.slice(1).map(([[x0, z0], [x1, z1]]) => ({
      geometry: box(0.03, 0.014, Math.hypot(x1 - x0, z1 - z0)),
      position: [(x0 + x1) / 2, RUNWAY.height + 0.007, (z0 + z1) / 2] as const,
      rotation: [0, Math.atan2(x1 - x0, z1 - z0), 0] as const,
    })),
  );

export function Runway({ materials: m, palette }: { materials: WorldMaterials; palette: Palette }) {
  const top = RUNWAY.height + 0.002;
  const mats = useDisposable(() => ({ body: lacquer(palette.accentSoft, 0.2), strip: glow('#ffffff') }), [palette]);
  return (
    <group>
      <mesh geometry={platformGeometry()} material={mats.body} castShadow receiveShadow />
      {quality.reflections === 'none' ? (
        <mesh geometry={topGeometry()} position={[0, top, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.runway} receiveShadow />
      ) : (
        <ReflectiveMesh
          geometry={topGeometry()}
          position={[0, top, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          resolution={quality.reflections === 'mirror' ? 512 : 256}
          mirror={0.7}
          mixStrength={0.8}
          color="#fff2f8"
          roughness={0.35}
        />
      )}
      <mesh geometry={stripGeometry()} material={mats.strip} />
    </group>
  );
}
