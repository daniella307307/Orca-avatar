import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { box, cylinder } from '../../three/geometry';
import { quality } from '../../three/Stage';
import { useDisposable } from '../../three/useDisposable';
import { gradientTexture, type WorldMaterials } from './materials';
import { mergedShape } from './merged';
import type { Vec3 } from './kit';
import { isShowRunning, useRunwayShow } from '../runwayShow';

const truss = () =>
  mergedShape('truss', [
    ...[0.1, -0.1].map((z) => ({ geometry: cylinder(0.025, 0.025, 4.8, 10), position: [0, 0, z] as const, rotation: [0, 0, Math.PI / 2] as const })),
    ...Array.from({ length: 13 }, (_, i) => ({ geometry: box(0.012, 0.24, 0.012), position: [-2.2 + i * 0.37, 0, 0] as const, rotation: [(i % 2 ? 1 : -1) * 0.6, 0, 0] as const })),
    ...[-2.4, 2.4].map((x) => ({ geometry: cylinder(0.006, 0.006, 1.2, 6), position: [x, 0.6, 0] as const })),
  ]);

const fixtureBody = () =>
  mergedShape('fixture', [
    { geometry: cylinder(0.08, 0.1, 0.22, 16), position: [0, -0.11, 0] },
    { geometry: box(0.03, 0.14, 0.03), position: [0, 0.07, 0] },
  ]);

const BEAM_IDLE = 0.16;
const BEAM_SHOW = 0.34;

const FIXTURES: readonly { x: number; aim: Vec3 }[] = [-1.8, -0.6, 0.6, 1.8].map((x) => ({ x, aim: [x * 0.25, 0.9, 0.2] }));

/** One stage light: housing, glowing lens and (above the low tier) a faint additive beam. */
function Fixture({ position, aim, m, beam }: { position: Vec3; aim: Vec3; m: WorldMaterials; beam: THREE.Material | null }) {
  const { quaternion, length, midpoint } = useMemo(() => {
    const from = new THREE.Vector3(...position);
    const to = new THREE.Vector3(...aim);
    const dir = to.clone().sub(from);
    const len = dir.length();
    dir.normalize();
    return {
      length: len,
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir),
      midpoint: from.clone().addScaledVector(dir, len / 2),
    };
  }, [position, aim]);
  return (
    <group>
      <group position={position} quaternion={quaternion}>
        <mesh geometry={fixtureBody()} material={m.white} />
        <mesh geometry={cylinder(0.075, 0.075, 0.01, 16)} material={m.glowWarm} position={[0, -0.225, 0]} />
      </group>
      {beam && (
        <mesh position={midpoint} quaternion={quaternion} material={beam} renderOrder={5}>
          <cylinderGeometry args={[0.04, Math.max(0.3, length * 0.14), length, 20, 1, true]} />
        </mesh>
      )}
    </group>
  );
}

/** Fashion-show lighting: a pipe truss overhead carrying four spots aimed at the runway. */
export function SpotRig({ m, position }: { m: WorldMaterials; position: Vec3 }) {
  const beam = useDisposable(() => {
    const alphaMap = gradientTexture([[0, '#000000'], [1, '#bbbbbb']]);
    return new THREE.MeshBasicMaterial({ color: '#fff3f8', alphaMap, transparent: true, opacity: BEAM_IDLE, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  }, []);
  // Lighting cue: the beams brighten while a show is on.
  useFrame((_, dt) => {
    const goal = isShowRunning(useRunwayShow.getState().phase) ? BEAM_SHOW : BEAM_IDLE;
    beam.opacity += (goal - beam.opacity) * (1 - Math.exp(-Math.min(dt, 0.1) * 3));
  });
  return (
    <group position={position}>
      <mesh geometry={truss()} material={m.white} />
      {FIXTURES.map(({ x, aim }) => (
        <Fixture key={x} position={[x, -0.05, 0]} aim={[aim[0], aim[1] - position[1], aim[2] - position[2]]} m={m} beam={quality.tier === 'low' ? null : beam} />
      ))}
    </group>
  );
}
