import type { HairStyleId } from '../../customization/catalog';
import { capsule, hairCurtain, shell, sphere, torus } from './geometry';
import type { MuseMaterials } from './materials';

interface Props {
  style: HairStyleId;
  m: MuseMaterials;
  segments: number;
}

const R = 0.118;

/** Crown and back of the head, open at the face. Shared by every style. */
function Cap({ m, segments }: Omit<Props, 'style'>) {
  return (
    <group position={[0, 0.112, -0.006]}>
      <mesh geometry={shell(segments, 0, Math.PI * 2, 0.95)} material={m.hair} scale={[R * 0.98, R * 1.06, R * 1.05]} />
      <mesh geometry={shell(segments, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9, 2.15)} material={m.hair} scale={[R, R * 1.04, R * 1.04]} />
    </group>
  );
}

export function Hair({ style, m, segments }: Props) {
  switch (style) {
    case 'long-waves':
    case 'curtain-bangs':
      return (
        <group>
          <Cap m={m} segments={segments} />
          <mesh geometry={hairCurtain(segments, 0.52, 0.19)} material={m.hair} position={[0, -0.15, -0.02]} />
          {style === 'curtain-bangs' &&
            [-1, 1].map((side) => (
              <mesh key={side} geometry={capsule(0.016, 0.07, segments)} material={m.hair} position={[side * 0.05, 0.172, 0.094]} rotation={[0.3, 0, side * 0.85]} />
            ))}
        </group>
      );
    case 'high-ponytail':
      return (
        <group>
          <Cap m={m} segments={segments} />
          <mesh geometry={torus(0.022, 0.006, segments)} material={m.gold} position={[0, 0.19, -0.09]} rotation={[1.1, 0, 0]} />
          <group position={[0, 0.19, -0.1]} rotation={[0.55, 0, 0]}>
            <mesh geometry={capsule(0.036, 0.16, segments)} material={m.hair} position={[0, -0.1, -0.02]} />
            <mesh geometry={capsule(0.028, 0.16, segments)} material={m.hair} position={[0, -0.25, -0.01]} rotation={[-0.25, 0, 0]} />
          </group>
        </group>
      );
    case 'sleek-bun':
      return (
        <group>
          <Cap m={m} segments={segments} />
          <mesh geometry={sphere(segments)} material={m.hair} scale={[0.058, 0.052, 0.054]} position={[0, 0.195, -0.085]} />
          <mesh geometry={torus(0.05, 0.005, segments)} material={m.gold} position={[0, 0.19, -0.075]} rotation={[1.2, 0, 0]} />
        </group>
      );
  }
}
