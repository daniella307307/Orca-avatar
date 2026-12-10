import * as THREE from 'three';
import { box, cached } from '../../three/geometry';
import { useDisposable } from '../../three/useDisposable';
import type { Palette } from '../palettes';
import { RUNWAY, RUNWAY_EDGES, RUNWAY_OUTLINE } from '../layout';
import { lacquer, glow, type WorldMaterials } from './materials';

/** The T-shaped platform as one extruded solid, so it is one draw call and one shadow caster. */
const platformGeometry = () =>
  cached('runway:platform', () => {
    // Shape space is (x, -z); rotateX(-90deg) then maps it onto the floor plane.
    const shape = new THREE.Shape(RUNWAY_OUTLINE.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: RUNWAY.height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return g;
  });

const topGeometry = () =>
  cached('runway:top', () => {
    const shape = new THREE.Shape(RUNWAY_OUTLINE.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    return g;
  });

/** Glowing LED strips tracing the platform's top edge. */
function EdgeStrips({ material }: { material: THREE.Material }) {
  return (
    <>
      {RUNWAY_EDGES.map(([[x0, z0], [x1, z1]], i) => {
        const length = Math.hypot(x1 - x0, z1 - z0);
        if (i === 0) return null; // the back edge hides behind the curtain
        return (
          <mesh
            key={i}
            geometry={box(0.03, 0.014, length)}
            material={material}
            position={[(x0 + x1) / 2, RUNWAY.height + 0.007, (z0 + z1) / 2]}
            rotation={[0, Math.atan2(x1 - x0, z1 - z0), 0]}
          />
        );
      })}
    </>
  );
}

export function Runway({ materials: m, palette }: { materials: WorldMaterials; palette: Palette }) {
  const mats = useDisposable(() => ({ body: lacquer(palette.accentSoft, 0.2), strip: glow('#ffffff') }), [palette]);
  return (
    <group>
      <mesh geometry={platformGeometry()} material={mats.body} castShadow receiveShadow />
      <mesh geometry={topGeometry()} material={m.runway} position={[0, RUNWAY.height + 0.002, 0]} receiveShadow />
      <EdgeStrips material={mats.strip} />
    </group>
  );
}
