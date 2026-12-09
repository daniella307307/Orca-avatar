import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import type { AvatarLook, OutfitId, ShoeId } from '../../customization/catalog';
import { box, capsule, cylinder, lathe, sphere, star, torus } from './geometry';
import type { MuseMaterials } from './materials';
import { TORSO_DEPTH } from './proportions';

/** Which body segments each outfit covers. Everything else shows skin. */
export type Segment = 'pelvis' | 'waist' | 'upperChest' | 'bust' | 'upperArm' | 'forearm' | 'thigh' | 'shin';

const COVERAGE: Record<OutfitId, ReadonlySet<Segment>> = {
  'wrap-dress': new Set(['pelvis', 'waist', 'upperChest', 'bust']),
  'blazer-set': new Set(['pelvis', 'waist', 'upperChest', 'bust', 'upperArm', 'forearm']),
  jumpsuit: new Set(['pelvis', 'waist', 'bust', 'thigh', 'shin']),
  lounge: new Set(['pelvis', 'bust', 'upperChest']),
  'evening-gown': new Set(['pelvis', 'waist', 'bust']),
};

export const covered = (outfit: OutfitId, segment: Segment) => COVERAGE[outfit].has(segment);

/** How far each shoe lifts the body off the floor. */
export const HEEL_LIFT: Record<ShoeId, number> = { stilettos: 0.055, 'ankle-boots': 0.035, sneakers: 0.03 };

/** Resting foot pitch: heels point the toes down. */
export const FOOT_PITCH: Record<ShoeId, number> = { stilettos: 0.55, 'ankle-boots': 0.3, sneakers: 0 };

interface Slot {
  look: AvatarLook;
  m: MuseMaterials;
  segments: number;
}

/** Skirts and shorts hang from the hips. */
export function HipsWear({ look, m, segments: s }: Slot) {
  switch (look.outfit) {
    case 'wrap-dress':
      return (
        <group>
          <mesh geometry={lathe('skirt-wrap', [[0.118, 0.12], [0.172, 0.0], [0.19, -0.08], [0.215, -0.24], [0.245, -0.4]], s, 0.82)} material={m.outfit} />
          <mesh geometry={torus(0.118, 0.008, s)} material={m.gold} position={[0, 0.115, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.72, 1]} />
          <group position={[0.1, 0.1, 0.075]}>
            <mesh geometry={sphere(12)} material={m.outfitDeep} scale={[0.018, 0.014, 0.012]} />
            {[-1, 1].map((side) => (
              <mesh key={side} geometry={capsule(0.008, 0.09, 8)} material={m.outfitDeep} position={[side * 0.012, -0.05, 0.01]} rotation={[0.1, 0, side * 0.25]} />
            ))}
          </group>
        </group>
      );
    case 'blazer-set':
      return <mesh geometry={lathe('skirt-pencil', [[0.118, 0.12], [0.172, -0.02], [0.182, -0.1], [0.165, -0.3], [0.15, -0.4]], s, 0.8)} material={m.outfit} />;
    case 'evening-gown':
      return (
        <group>
          <mesh geometry={lathe('gown', [[0.118, 0.12], [0.174, -0.02], [0.19, -0.15], [0.28, -0.55], [0.42, -0.94]], s, 0.85)} material={m.outfit} />
          <GownStars m={m} />
        </group>
      );
    case 'lounge':
      return (
        <group>
          {[-1, 1].map((side) => (
            <mesh key={side} geometry={lathe('shorts', [[0.098, 0.0], [0.1, -0.08], [0.097, -0.13]], s)} material={m.outfit} position={[side * 0.092, -0.04, 0]} />
          ))}
          <mesh geometry={torus(0.12, 0.012, s)} material={m.white} position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.72, 1]} />
        </group>
      );
    case 'jumpsuit':
      return <mesh geometry={torus(0.118, 0.01, s)} material={m.gold} position={[0, 0.11, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.72, 1]} />;
  }
}

function GownStars({ m }: { m: MuseMaterials }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((c, i) => c.scale.setScalar(0.007 + 0.004 * Math.sin(clock.elapsedTime * 2 + i)));
  });
  const points: [number, number, number][] = [
    [0.12, -0.3, 0.2], [-0.16, -0.5, 0.22], [0.2, -0.7, 0.26], [-0.05, -0.8, 0.33], [0.3, -0.45, 0.05], [-0.28, -0.75, 0.12], [0.02, -0.55, 0.25],
  ];
  return (
    <group ref={group}>
      {points.map((p, i) => (
        <mesh key={i} geometry={star()} material={m.gold} position={p} />
      ))}
    </group>
  );
}

/** Bodice details on the chest. */
export function ChestWear({ look, m, segments: s }: Slot) {
  switch (look.outfit) {
    case 'blazer-set':
      return (
        <group>
          {[-1, 1].map((side) => (
            <mesh key={side} geometry={box(0.035, 0.2, 0.006)} material={m.outfitDeep} position={[side * 0.04, 0.08, 0.104]} rotation={[-0.2, 0, side * 0.32]} />
          ))}
          <mesh geometry={sphere(10)} material={m.gold} scale={0.009} position={[0, -0.03, 0.1]} />
        </group>
      );
    case 'jumpsuit':
      return (
        <group>
          {[-1, 1].map((side) => (
            <mesh key={side} geometry={capsule(0.012, 0.14, s)} material={m.outfit} position={[side * 0.035, 0.15, 0.06]} rotation={[-0.5, 0, side * 0.45]} />
          ))}
        </group>
      );
    case 'lounge':
      return <mesh geometry={lathe('crop-hem', [[0.137, -0.03], [0.139, 0.0]], s, TORSO_DEPTH)} material={m.white} />;
    case 'wrap-dress':
    case 'evening-gown':
      return <mesh geometry={lathe('bodice-band', [[0.142, 0.03], [0.149, 0.06]], s, TORSO_DEPTH + 0.02)} material={look.outfit === 'evening-gown' ? m.gold : m.outfitDeep} />;
  }
}

/** Wide-leg flare for the jumpsuit, boot shafts for boots. Hangs from the knee. */
export function KneeWear({ look, m, segments: s }: Slot) {
  return (
    <>
      {look.outfit === 'jumpsuit' && <mesh geometry={lathe('flare', [[0.062, 0.0], [0.085, -0.2], [0.12, -0.42]], s)} material={m.outfit} />}
      {look.shoes === 'ankle-boots' && look.outfit !== 'jumpsuit' && (
        <mesh geometry={lathe('boot-shaft', [[0.05, -0.22], [0.034, -0.38], [0.034, -0.41]], s)} material={m.patent} />
      )}
    </>
  );
}

export function Shoe({ shoes, m, segments: s }: { shoes: ShoeId; m: MuseMaterials; segments: number }) {
  switch (shoes) {
    case 'stilettos':
      return (
        <group>
          <mesh geometry={sphere(s)} material={m.patent} scale={[0.036, 0.026, 0.088]} position={[0, -0.03, 0.055]} />
          <mesh geometry={cylinder(0.006, 0.004, 0.085, 8)} material={m.patent} position={[0, -0.075, -0.02]} rotation={[-0.55, 0, 0]} />
          <mesh geometry={torus(0.03, 0.004, s)} material={m.gold} position={[0, 0.005, 0]} rotation={[Math.PI / 2, 0, 0]} />
        </group>
      );
    case 'ankle-boots':
      return (
        <group>
          <mesh geometry={sphere(s)} material={m.patent} scale={[0.04, 0.038, 0.09]} position={[0, -0.03, 0.05]} />
          <mesh geometry={box(0.04, 0.05, 0.04)} material={m.patent} position={[0, -0.06, -0.02]} rotation={[-0.3, 0, 0]} />
        </group>
      );
    case 'sneakers':
      return (
        <group>
          <mesh geometry={sphere(s)} material={m.outfit} scale={[0.042, 0.034, 0.1]} position={[0, -0.035, 0.05]} />
          <mesh geometry={box(0.088, 0.035, 0.21)} material={m.white} position={[0, -0.07, 0.045]} />
        </group>
      );
  }
}

export function Pendant({ m }: { m: MuseMaterials }) {
  return (
    <group>
      <mesh geometry={torus(0.06, 0.0025, 24)} material={m.gold} position={[0, 0.17, 0.02]} rotation={[Math.PI / 2 - 0.35, 0, 0]} scale={[1, 0.85, 1]} />
      <mesh geometry={star()} material={m.gem} scale={0.014} position={[0, 0.132, 0.1]} />
    </group>
  );
}

export function Hoops({ m }: { m: MuseMaterials }) {
  return (
    <>
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={torus(0.016, 0.0025, 20)} material={m.gold} position={[side * 0.1, 0.06, 0.005]} rotation={[0, Math.PI / 2, 0]} />
      ))}
    </>
  );
}

export function Cuff({ m }: { m: MuseMaterials }) {
  return (
    <group position={[0, -0.21, 0]}>
      <mesh geometry={torus(0.027, 0.005, 20)} material={m.gold} rotation={[Math.PI / 2, 0, 0]} />
      <mesh geometry={star()} material={m.gem} scale={0.008} position={[0, 0, 0.028]} />
    </group>
  );
}

export function Handbag({ m }: { m: MuseMaterials }) {
  return (
    <group position={[0.045, -0.05, 0]}>
      <mesh geometry={torus(0.05, 0.004, 20)} material={m.gold} rotation={[0, Math.PI / 2, 0]} scale={[1, 1, 0.8]} />
      <mesh geometry={box(0.03, 0.09, 0.13)} material={m.outfitDeep} position={[0.01, -0.08, 0]} />
      <mesh geometry={box(0.034, 0.012, 0.03)} material={m.gold} position={[0.01, -0.045, 0]} />
    </group>
  );
}

export function Sunglasses({ m }: { m: MuseMaterials }) {
  return (
    <group position={[0, 0.108, 0.1]}>
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={sphere(16)} material={m.glass} scale={[0.028, 0.019, 0.006]} position={[side * 0.039, 0, 0.004]} rotation={[0, 0, side * -0.25]} />
      ))}
      <mesh geometry={box(0.02, 0.003, 0.003)} material={m.gold} position={[0, 0.004, 0.006]} />
    </group>
  );
}

export function StarHalo({ m }: { m: MuseMaterials }) {
  const ring = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ring.current) ring.current.rotation.y += dt * 0.6;
  });
  return (
    <group ref={ring} position={[0, 0.27, -0.01]}>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return <mesh key={i} geometry={star()} material={m.gold} scale={0.012} position={[Math.cos(a) * 0.13, Math.sin(a * 2) * 0.01, Math.sin(a) * 0.13]} />;
      })}
    </group>
  );
}
