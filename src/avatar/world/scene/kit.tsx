import { Line } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { activityBus } from '../../../activity/bus';
import type { InteractionTarget } from '../../../activity/events';
import { star } from '../../three/geometry';
import { useDisposable } from '../../three/useDisposable';

export type Vec3 = [number, number, number];

/** Pointer handlers that emit an `avatar.interacted` event and run `onUse`. */
export function useClickable(target: InteractionTarget, onUse?: () => void) {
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

/** Scorpius, stylised: claws, Antares at the heart, the curling tail and stinger. */
const SCORPIUS: [number, number][] = [
  [-1.25, 1.05], [-1.0, 0.85], [-1.2, 0.6], [-1.0, 0.85], [-0.7, 0.7], [-0.45, 0.5], [-0.25, 0.28],
  [-0.12, 0.02], [-0.02, -0.28], [0.2, -0.48], [0.48, -0.56], [0.74, -0.46], [0.86, -0.22], [0.76, -0.04],
];
const ANTARES = 5;

export function Constellation({ position, scale, color }: { position: Vec3; scale: number; color: string }) {
  const group = useRef<THREE.Group>(null);
  const points = useMemo(() => SCORPIUS.map(([x, y]) => new THREE.Vector3(x, y, 0)), []);
  const mats = useDisposable(
    () => ({
      star: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      antares: new THREE.MeshBasicMaterial({ color: '#ff8fb8' }),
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
      <Line points={points} color={color} lineWidth={1.5} transparent opacity={0.8} />
      <group ref={group}>
        {points.map((p, i) => (
          <mesh key={i} geometry={star()} material={i === ANTARES ? mats.antares : mats.star} position={p} scale={0.04} />
        ))}
      </group>
    </group>
  );
}

/** Deterministic twinkles scattered on the upper half of a sky dome. */
export function StarField({ color = '#ffffff', radius = 25, count = 900 }: { color?: string; radius?: number; count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const geometry = useDisposable(() => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2;
      const y = 0.05 + rand() * 0.95;
      const r = Math.sqrt(1 - y * y);
      positions.set([Math.cos(theta) * r * radius, y * radius, Math.sin(theta) * r * radius], i * 3);
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3));
  }, [count, radius]);
  const material = useDisposable(() => new THREE.PointsMaterial({ color, size: 0.1, sizeAttenuation: true, transparent: true, opacity: 0.95, fog: false }), [color]);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.005;
  });
  return <points ref={ref} geometry={geometry} material={material} />;
}
