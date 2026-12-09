import { Line } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDisposable } from '../three/useDisposable';
import * as THREE from 'three';
import { activityBus } from '../../activity/bus';
import type { InteractionTarget } from '../../activity/events';
import type { EnvironmentId } from '../customization/catalog';
import { box, cylinder, sphere, star, torus } from '../three/figure/geometry';
import { quality } from '../three/Stage';

interface Palette {
  floor: string;
  wall: string;
  accent: string;
  glow: string;
}

const PALETTES: Record<EnvironmentId, Palette> = {
  'midnight-loft': { floor: '#1a0f1a', wall: '#231126', accent: '#6d1a30', glow: '#d9a7ff' },
  'plum-studio': { floor: '#3a1336', wall: '#5b2152', accent: '#8a4bd0', glow: '#ffc8f0' },
  'celestial-terrace': { floor: '#1d1626', wall: '#0b0714', accent: '#2b1a4a', glow: '#bfe0ff' },
};

/** Scorpius, stylised: claws, Antares at the heart, the curling tail and stinger. */
const SCORPIUS: [number, number][] = [
  [-1.25, 1.05], [-1.0, 0.85], [-1.2, 0.6], [-1.0, 0.85], [-0.7, 0.7], [-0.45, 0.5], [-0.25, 0.28],
  [-0.12, 0.02], [-0.02, -0.28], [0.2, -0.48], [0.48, -0.56], [0.74, -0.46], [0.86, -0.22], [0.76, -0.04],
];
const ANTARES = 5;

function Constellation({ position, scale, color }: { position: [number, number, number]; scale: number; color: string }) {
  const group = useRef<THREE.Group>(null);
  const points = useMemo(() => SCORPIUS.map(([x, y]) => new THREE.Vector3(x, y, 0)), []);
  const mats = useDisposable(
    () => ({
      star: new THREE.MeshBasicMaterial({ color: '#fff4fb' }),
      antares: new THREE.MeshBasicMaterial({ color: '#ff6b6b' }),
    }),
    [],
  );
  useFrame(({ clock }) => {
    group.current?.children.forEach((c, i) => {
      if (c.type === 'Mesh') c.scale.setScalar(0.035 + 0.012 * Math.sin(clock.elapsedTime * 1.7 + i * 1.3));
    });
  });
  return (
    <group position={position} scale={scale}>
      <Line points={points} color={color} lineWidth={1} transparent opacity={0.45} />
      <group ref={group}>
        {points.map((p, i) => (
          <mesh key={i} geometry={star()} material={i === ANTARES ? mats.antares : mats.star} position={p} scale={0.04} />
        ))}
      </group>
    </group>
  );
}

/** Deterministic star field on the upper half of a sky dome. */
function StarField() {
  const ref = useRef<THREE.Points>(null);
  const geometry = useDisposable(() => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const positions = new Float32Array(1500 * 3);
    for (let i = 0; i < 1500; i++) {
      const theta = rand() * Math.PI * 2;
      const y = 0.05 + rand() * 0.95;
      const r = Math.sqrt(1 - y * y);
      positions.set([Math.cos(theta) * r * 25, y * 25, Math.sin(theta) * r * 25], i * 3);
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3));
  }, []);
  const material = useDisposable(() => new THREE.PointsMaterial({ color: '#f3e9ff', size: 0.09, sizeAttenuation: true, transparent: true, opacity: 0.9 }), []);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.005;
  });
  return <points ref={ref} geometry={geometry} material={material} />;
}

function useClickable(target: InteractionTarget, onUse?: () => void) {
  const [hovered, setHovered] = useState(false);
  return {
    hovered,
    handlers: {
      onClick: (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        activityBus.emit({ type: 'avatar.interacted', target });
        onUse?.();
      },
      onPointerOver: (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      },
      onPointerOut: () => {
        setHovered(false);
        document.body.style.cursor = '';
      },
    },
  };
}

function StarOrb({ position, color }: { position: [number, number, number]; color: string }) {
  const orb = useRef<THREE.Mesh>(null);
  const [lit, setLit] = useState(false);
  const { hovered, handlers } = useClickable('orb', () => setLit((v) => !v));
  const material = useDisposable(() => new THREE.MeshStandardMaterial({ color, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85, emissive: color, emissiveIntensity: 0.4 }), [color]);
  useFrame(({ clock }) => {
    if (!orb.current) return;
    orb.current.position.y = 1.02 + Math.sin(clock.elapsedTime * 1.4) * 0.03;
    material.emissiveIntensity = (lit ? 1.6 : 0.4) + (hovered ? 0.4 : 0);
  });
  const pedestal = useDisposable(() => new THREE.MeshStandardMaterial({ color: '#1d0f20', metalness: 0.4, roughness: 0.3 }), []);
  return (
    <group position={position}>
      <mesh geometry={cylinder(0.12, 0.16, 0.9, 24)} material={pedestal} position={[0, 0.45, 0]} />
      <mesh ref={orb} geometry={sphere(32)} material={material} scale={0.13} {...handlers} />
      {quality.propLights && <pointLight position={[0, 1.05, 0]} color={color} intensity={lit ? 3 : 0.8} distance={3} />}
    </group>
  );
}

function Lamp({ position }: { position: [number, number, number] }) {
  const [on, setOn] = useState(true);
  const { handlers } = useClickable('lamp', () => setOn((v) => !v));
  const mats = useDisposable(
    () => ({
      wood: new THREE.MeshStandardMaterial({ color: '#2b1620', roughness: 0.6 }),
      gold: new THREE.MeshStandardMaterial({ color: '#e7bd68', metalness: 1, roughness: 0.25 }),
      shade: new THREE.MeshStandardMaterial({ color: '#ffe3c2', emissive: '#ffcf8f', emissiveIntensity: 1, side: THREE.DoubleSide }),
    }),
    [],
  );
  useEffect(() => {
    mats.shade.emissiveIntensity = on ? 1.2 : 0.05;
  }, [mats, on]);
  return (
    <group position={position}>
      <mesh geometry={box(0.9, 0.05, 0.45)} material={mats.wood} position={[0, 0.74, 0]} />
      {[-0.4, 0.4].map((x) => (
        <mesh key={x} geometry={cylinder(0.02, 0.02, 0.74, 8)} material={mats.gold} position={[x, 0.37, 0]} />
      ))}
      <group position={[0.25, 0.77, 0]} {...handlers}>
        <mesh geometry={cylinder(0.01, 0.01, 0.35, 8)} material={mats.gold} position={[0, 0.17, 0]} />
        <mesh geometry={cylinder(0.06, 0.12, 0.13, 24)} material={mats.shade} position={[0, 0.38, 0]} />
        <mesh geometry={cylinder(0.07, 0.07, 0.02, 24)} material={mats.gold} />
      </group>
      {quality.propLights && <pointLight position={[0.25, 1.05, 0.1]} color="#ffcf8f" intensity={on ? 2.2 : 0} distance={3.5} />}
    </group>
  );
}

function Plant({ position }: { position: [number, number, number] }) {
  const leaves = useRef<THREE.Group>(null);
  const wiggle = useRef(0);
  const { handlers } = useClickable('plant', () => (wiggle.current = 1));
  const mats = useDisposable(
    () => ({ pot: new THREE.MeshStandardMaterial({ color: '#e7bd68', metalness: 0.8, roughness: 0.3 }), leaf: new THREE.MeshStandardMaterial({ color: '#3d6b4f', roughness: 0.6 }) }),
    [],
  );
  useFrame(({ clock }, dt) => {
    wiggle.current = Math.max(0, wiggle.current - dt);
    if (leaves.current) leaves.current.rotation.z = Math.sin(clock.elapsedTime * 14) * 0.15 * wiggle.current;
  });
  return (
    <group position={position} {...handlers}>
      <mesh geometry={cylinder(0.16, 0.12, 0.32, 20)} material={mats.pot} position={[0, 0.16, 0]} />
      <group ref={leaves} position={[0, 0.32, 0]}>
        {Array.from({ length: 7 }, (_, i) => {
          const a = (i / 7) * Math.PI * 2;
          return <mesh key={i} geometry={sphere(12)} material={mats.leaf} scale={[0.05, 0.28, 0.12]} position={[Math.cos(a) * 0.08, 0.22, Math.sin(a) * 0.08]} rotation={[Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5]} />;
        })}
      </group>
    </group>
  );
}

function Vanity({ position, onOpen }: { position: [number, number, number]; onOpen: () => void }) {
  const { hovered, handlers } = useClickable('vanity', onOpen);
  const mats = useDisposable(
    () => ({
      frame: new THREE.MeshStandardMaterial({ color: '#e7bd68', metalness: 1, roughness: 0.2 }),
      glass: new THREE.MeshStandardMaterial({ color: '#cbb6e6', metalness: 1, roughness: 0.05, emissive: '#3a1a4a', emissiveIntensity: 0.3 }),
    }),
    [],
  );
  useEffect(() => {
    mats.glass.emissiveIntensity = hovered ? 0.8 : 0.3;
  }, [mats, hovered]);
  return (
    <group position={position} rotation={[0, -0.5, 0]} {...handlers}>
      <mesh geometry={torus(0.42, 0.03, 32)} material={mats.frame} position={[0, 1.25, 0]} scale={[0.75, 1.15, 1]} />
      <mesh material={mats.glass} position={[0, 1.25, -0.01]} scale={[0.75, 1.15, 1]}>
        <circleGeometry args={[0.41, 48]} />
      </mesh>
      <mesh geometry={box(0.06, 0.8, 0.06)} material={mats.frame} position={[0, 0.4, 0]} />
      <mesh geometry={cylinder(0.25, 0.3, 0.04, 24)} material={mats.frame} position={[0, 0.02, 0]} />
    </group>
  );
}

export function WorldScene({ environment, onOpenWardrobe }: { environment: EnvironmentId; onOpenWardrobe: () => void }) {
  const p = PALETTES[environment];
  const mats = useDisposable(
    () => ({
      floor: new THREE.MeshStandardMaterial({ color: p.floor, roughness: 0.35, metalness: 0.2 }),
      wall: new THREE.MeshStandardMaterial({ color: p.wall, roughness: 0.9, side: THREE.DoubleSide }),
      rug: new THREE.MeshStandardMaterial({ color: p.accent, roughness: 0.95 }),
      trim: new THREE.MeshStandardMaterial({ color: '#e7bd68', metalness: 1, roughness: 0.3 }),
      sky: new THREE.MeshBasicMaterial({ color: '#0a0618' }),
    }),
    [p],
  );

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={mats.floor} receiveShadow>
        <circleGeometry args={[6, 64]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} material={mats.rug}>
        <circleGeometry args={[1.1, 64]} />
      </mesh>
      <mesh geometry={torus(1.1, 0.012, 48)} material={mats.trim} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} />

      {environment === 'midnight-loft' && (
        <>
          <mesh position={[0, 2, -3]} material={mats.wall}>
            <planeGeometry args={[12, 4]} />
          </mesh>
          <mesh position={[0, 2.1, -2.98]} material={mats.sky}>
            <circleGeometry args={[1.5, 48, 0, Math.PI]} />
          </mesh>
          <mesh position={[0, 1.35, -2.98]} material={mats.sky}>
            <planeGeometry args={[3, 1.5]} />
          </mesh>
          <Constellation position={[0, 2.0, -2.95]} scale={0.95} color={p.glow} />
          <Lamp position={[-2.1, 0, -1.6]} />
        </>
      )}

      {environment === 'plum-studio' && (
        <>
          {/* Cyclorama: open towards the camera (+Z is theta 0). */}
          <mesh position={[0, 2.5, -0.5]} material={mats.wall}>
            <cylinderGeometry args={[3.6, 3.6, 5, 48, 1, true, 0.9, Math.PI * 2 - 1.8]} />
          </mesh>
          <mesh position={[0, 0.05, 0]} material={mats.trim}>
            <cylinderGeometry args={[0.95, 1, 0.1, 48]} />
          </mesh>
          <Constellation position={[1.7, 2.4, -2.6]} scale={0.7} color={p.glow} />
          {[-1.4, 1.4].map((x) => (
            <spotLight key={x} position={[x, 4, 2]} angle={0.4} penumbra={0.8} intensity={14} color={p.glow} target-position={[0, 1, 0]} />
          ))}
        </>
      )}

      {environment === 'celestial-terrace' && (
        <>
          <mesh>
            <sphereGeometry args={[30, 32, 16]} />
            <meshBasicMaterial color="#0a0618" side={THREE.BackSide} />
          </mesh>
          <StarField />
          <mesh position={[2.6, 3.8, -10]}>
            <sphereGeometry args={[0.75, 48, 48]} />
            <meshBasicMaterial color="#f6e7ff" />
          </mesh>
          <Constellation position={[-1.8, 2.6, -4]} scale={1.4} color={p.glow} />
          {Array.from({ length: 9 }, (_, i) => {
            const a = Math.PI + (i / 8) * Math.PI;
            return <mesh key={i} geometry={cylinder(0.05, 0.06, 0.8, 12)} material={mats.trim} position={[Math.cos(a) * 3.2, 0.4, Math.sin(a) * 3.2 * 0.6 - 0.8]} />;
          })}
        </>
      )}

      <StarOrb position={[1.6, 0, -0.9]} color={p.glow} />
      <Plant position={[-1.7, 0, 0.4]} />
      <Vanity position={[2.3, 0, 0.6]} onOpen={onOpenWardrobe} />
    </group>
  );
}
