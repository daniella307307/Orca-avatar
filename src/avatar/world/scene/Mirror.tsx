import { box } from '../../three/geometry';
import { quality } from '../../three/Stage';
import type { Vec3 } from './kit';
import { archFrame, archPane } from './Decor';
import type { WorldMaterials } from './materials';
import { ReflectiveMesh } from './Reflection';

const W = 0.95;
const H = 2.15;

/**
 * A free-standing arched full-length mirror. The pane here is the stylised
 * frosted glass used on every tier; reflective tiers swap it in 1c.
 */
export function FullLengthMirror({ m, position, rotationY = 0 }: { m: WorldMaterials; position: Vec3; rotationY?: number }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <group position={[0, 0.12, 0]} rotation={[-0.07, 0, 0]}>
        {quality.reflections === 'mirror' ? (
          <ReflectiveMesh geometry={archPane(W, H)} position={[0, 0, 0.01]} resolution={512} every={4} mirror={1} mixStrength={1.15} color="#f3ebff" roughness={0.2} />
        ) : (
          <mesh geometry={archPane(W, H)} position={[0, 0, 0.01]} material={m.mirror} />
        )}
        <mesh geometry={archFrame(W + 0.1, H + 0.05, 0.075, 0.07)} material={m.lacquerWhite} position={[0, -0.02, -0.03]} castShadow />
      </group>
      {[-0.32, 0.32].map((x) => (
        <mesh key={x} geometry={box(0.03, 1.5, 0.03)} material={m.metal} position={[x, 0.75, -0.28]} rotation={[0.34, 0, 0]} castShadow />
      ))}
      <mesh geometry={box(0.95, 0.04, 0.5)} material={m.lacquerWhite} position={[0, 0.02, -0.1]} receiveShadow />
    </group>
  );
}
