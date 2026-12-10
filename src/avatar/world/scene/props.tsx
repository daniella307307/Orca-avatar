import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { box, cylinder, sphere, torus } from '../../three/geometry';
import { quality } from '../../three/Stage';
import { useDisposable } from '../../three/useDisposable';
import type { Palette } from '../palettes';
import { glow, lacquer, metal } from './materials';
import { mergedShape } from './merged';
import { BulbRing } from './Decor';
import { useClickable, type Vec3 } from './kit';

/** Crystal orb on a pedestal. Tap it to light it up. */
export function StarOrb({ position, palette }: { position: Vec3; palette: Palette }) {
  const orb = useRef<THREE.Mesh>(null);
  const [lit, setLit] = useState(false);
  const { hovered, handlers } = useClickable('orb', () => setLit((v) => !v));
  const mats = useDisposable(
    () => ({
      orb: new THREE.MeshPhysicalMaterial({ color: '#f3e8ff', roughness: 0.06, transmission: 0, transparent: true, opacity: 0.9, emissive: palette.accent, emissiveIntensity: 0.4, clearcoat: 1 }),
      pedestal: lacquer('#fffafc'),
      band: metal(palette.metal),
    }),
    [palette],
  );
  useFrame(({ clock }) => {
    if (!orb.current) return;
    orb.current.position.y = 1.05 + Math.sin(clock.elapsedTime * 1.4) * 0.03;
    mats.orb.emissiveIntensity = (lit ? 1.5 : 0.45) + (hovered ? 0.4 : 0);
  });
  return (
    <group position={position}>
      <mesh geometry={cylinder(0.11, 0.17, 0.85, 28)} material={mats.pedestal} position={[0, 0.425, 0]} castShadow receiveShadow />
      <mesh geometry={cylinder(0.2, 0.22, 0.05, 28)} material={mats.pedestal} position={[0, 0.025, 0]} />
      <mesh geometry={torus(0.115, 0.012, 32)} material={mats.band} position={[0, 0.85, 0]} rotation={[Math.PI / 2, 0, 0]} />
      <mesh ref={orb} geometry={sphere(32)} material={mats.orb} scale={0.14} {...handlers} />
      {quality.propLights && <pointLight position={[0, 1.1, 0]} color={palette.accent} intensity={lit ? 3 : 0.8} distance={3} />}
    </group>
  );
}

/** Pastel floor lamp with a pleated shade. Tap to switch it on or off. */
export function Lamp({ position, palette }: { position: Vec3; palette: Palette }) {
  const [on, setOn] = useState(true);
  const { handlers } = useClickable('lamp', () => setOn((v) => !v));
  const mats = useDisposable(
    () => ({
      base: lacquer('#ffffff'),
      pole: metal(palette.metal),
      shade: new THREE.MeshStandardMaterial({ color: '#fff3e2', emissive: '#ffd9a8', emissiveIntensity: 1, side: THREE.DoubleSide }),
    }),
    [palette],
  );
  useEffect(() => {
    mats.shade.emissiveIntensity = on ? 0.9 : 0.04;
  }, [mats, on]);
  return (
    <group position={position}>
      <mesh geometry={cylinder(0.17, 0.19, 0.04, 32)} material={mats.base} position={[0, 0.02, 0]} />
      <mesh geometry={cylinder(0.012, 0.012, 1.45, 10)} material={mats.pole} position={[0, 0.74, 0]} />
      <group position={[0, 1.5, 0]} {...handlers}>
        <mesh geometry={cylinder(0.14, 0.24, 0.3, 32)} material={mats.shade} position={[0, 0.1, 0]} />
        <mesh geometry={sphere(16)} material={mats.pole} scale={0.03} position={[0, 0.27, 0]} />
      </group>
      {quality.propLights && <pointLight position={[0, 1.55, 0.1]} color="#ffd9a8" intensity={on ? 2 : 0} distance={4} />}
    </group>
  );
}

/** Six tall or five short fronds baked into one mesh. */
const leafGeometry = (tall: boolean) =>
  mergedShape(
    `fern:${tall}`,
    Array.from({ length: 11 }, (_, i) => i)
      .filter((i) => (i % 2 === 0) === tall)
      .map((i) => {
        const a = (i / 11) * Math.PI * 2;
        return {
          geometry: sphere(12),
          scale: [0.05, tall ? 0.36 : 0.26, 0.13] as const,
          position: [Math.cos(a) * 0.1, tall ? 0.3 : 0.22, Math.sin(a) * 0.1] as const,
          rotation: [Math.sin(a) * 0.55, -a, -Math.cos(a) * 0.55] as const,
        };
      }),
  );

/** Potted fern. Tap to make it wiggle. */
export function Plant({ position, palette, scale = 1 }: { position: Vec3; palette: Palette; scale?: number }) {
  const leaves = useRef<THREE.Group>(null);
  const wiggle = useRef(0);
  const { handlers } = useClickable('plant', () => (wiggle.current = 1));
  const mats = useDisposable(
    () => ({ pot: lacquer(palette.accentSoft), rim: metal(palette.metal), leaf: new THREE.MeshStandardMaterial({ color: '#8fcfa6', roughness: 0.65 }), leaf2: new THREE.MeshStandardMaterial({ color: '#b3e3c4', roughness: 0.65 }) }),
    [palette],
  );
  useFrame(({ clock }, dt) => {
    wiggle.current = Math.max(0, wiggle.current - dt);
    if (leaves.current) leaves.current.rotation.z = Math.sin(clock.elapsedTime * 14) * 0.15 * wiggle.current;
  });
  return (
    <group position={position} scale={scale} {...handlers}>
      <mesh geometry={cylinder(0.2, 0.14, 0.36, 24)} material={mats.pot} position={[0, 0.18, 0]} castShadow />
      <mesh geometry={torus(0.2, 0.012, 24)} material={mats.rim} position={[0, 0.36, 0]} rotation={[Math.PI / 2, 0, 0]} />
      <group ref={leaves} position={[0, 0.36, 0]}>
        <mesh geometry={leafGeometry(true)} material={mats.leaf} castShadow />
        <mesh geometry={leafGeometry(false)} material={mats.leaf2} castShadow />
      </group>
    </group>
  );
}

/** Dressing table with a bulb-lit mirror. Tapping it opens the wardrobe. */
export function Vanity({ position, rotationY = 0, onOpen, palette }: { position: Vec3; rotationY?: number; onOpen: () => void; palette: Palette }) {
  const { hovered, handlers } = useClickable('vanity', onOpen);
  const mats = useDisposable(
    () => ({
      wood: lacquer('#fffafc'),
      top: lacquer('#ffffff', 0.05),
      gold: metal(palette.metal),
      glass: new THREE.MeshStandardMaterial({ color: '#f2eaff', roughness: 0.04, metalness: quality.tier === 'low' ? 0.1 : 0.7, emissive: palette.glow, emissiveIntensity: 0.25 }),
      bulb: glow('#fff6e0'),
      cushion: new THREE.MeshStandardMaterial({ color: palette.fabric[0], roughness: 0.9 }),
      pink: lacquer(palette.accent),
      lilac: lacquer(palette.fabric[1]),
      crystal: new THREE.MeshPhysicalMaterial({ color: '#e9f3ff', roughness: 0.05, transparent: true, opacity: 0.75, clearcoat: 1 }),
    }),
    [palette],
  );
  useEffect(() => {
    mats.glass.emissiveIntensity = hovered ? 0.7 : 0.25;
  }, [mats, hovered]);
  return (
    <group position={position} rotation={[0, rotationY, 0]} {...handlers}>
      {/* desk */}
      <mesh geometry={box(1.15, 0.05, 0.48)} material={mats.top} position={[0, 0.76, 0]} castShadow receiveShadow />
      {[-0.5, 0.5].map((x) => (
        <group key={x}>
          <mesh geometry={box(0.04, 0.74, 0.04)} material={mats.gold} position={[x, 0.37, 0.18]} />
          <mesh geometry={box(0.04, 0.74, 0.04)} material={mats.gold} position={[x, 0.37, -0.18]} />
        </group>
      ))}
      <mesh geometry={box(0.5, 0.18, 0.4)} material={mats.wood} position={[0.28, 0.62, 0]} castShadow />
      <mesh geometry={sphere(10)} material={mats.gold} scale={0.015} position={[0.28, 0.62, 0.21]} />
      {/* round mirror ringed with bulbs */}
      <mesh position={[0, 1.4, -0.2]} material={mats.glass}>
        <circleGeometry args={[0.36, 48]} />
      </mesh>
      <mesh geometry={torus(0.37, 0.018, 48)} material={mats.gold} position={[0, 1.4, -0.195]} />
      <BulbRing radius={0.435} count={16} material={mats.bulb} position={[0, 1.4, -0.18]} />
      <mesh geometry={box(0.04, 0.3, 0.04)} material={mats.gold} position={[0, 0.95, -0.2]} />
      {/* things on the desk */}
      <mesh geometry={cylinder(0.035, 0.04, 0.11, 16)} material={mats.crystal} position={[-0.38, 0.84, 0.05]} />
      <mesh geometry={cylinder(0.012, 0.012, 0.04, 8)} material={mats.gold} position={[-0.38, 0.92, 0.05]} />
      <mesh geometry={cylinder(0.03, 0.03, 0.14, 16)} material={mats.pink} position={[-0.27, 0.86, -0.03]} />
      <mesh geometry={cylinder(0.025, 0.03, 0.09, 16)} material={mats.lilac} position={[-0.19, 0.83, 0.07]} />
      <mesh geometry={cylinder(0.05, 0.05, 0.03, 20)} material={mats.pink} position={[0.15, 0.8, 0.1]} />
      <mesh geometry={cylinder(0.04, 0.035, 0.1, 16)} material={mats.wood} position={[0.4, 0.84, -0.08]} />
      {[0, 1, 2].map((i) => (
        <mesh key={i} geometry={cylinder(0.006, 0.006, 0.12, 6)} material={mats.gold} position={[0.4 + (i - 1) * 0.015, 0.95, -0.08]} rotation={[0, 0, (i - 1) * 0.2]} />
      ))}
      {/* stool */}
      <group position={[-0.15, 0, 0.55]}>
        <mesh geometry={cylinder(0.2, 0.18, 0.1, 28)} material={mats.cushion} position={[0, 0.44, 0]} castShadow />
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} geometry={cylinder(0.014, 0.014, 0.4, 6)} material={mats.gold} position={[Math.cos(i * 1.57 + 0.78) * 0.13, 0.2, Math.sin(i * 1.57 + 0.78) * 0.13]} />
        ))}
      </group>
    </group>
  );
}
