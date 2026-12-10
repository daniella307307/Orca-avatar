import { Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { box, cached, cylinder, sphere, star, torus } from '../../three/geometry';
import { useDisposable } from '../../three/useDisposable';
import type { Palette } from '../palettes';
import type { Vec3 } from './kit';
import { glow, gradientTexture, lacquer, velvetOf, type WorldMaterials } from './materials';
import { curtainGeometry } from './merged';

/** An arch-topped slab: width `w`, total height `h`, centred on x with its base at y=0. */
export function archShape(w: number, h: number): THREE.Shape {
  const r = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, h - r);
  s.absarc(0, h - r, r, 0, Math.PI, false);
  s.lineTo(-r, 0);
  return s;
}

/** Flat arch with UVs remapped to 0..1 so gradient textures fit it. */
export const archPane = (w: number, h: number) =>
  cached(`arch-pane:${w}:${h}`, () => {
    const g = new THREE.ShapeGeometry(archShape(w, h), 24);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + w / 2) / w, uv.getY(i) / h);
    return g;
  });

/** Arch-shaped frame: an extruded outline with the pane cut out. */
export const archFrame = (w: number, h: number, border: number, depth: number) =>
  cached(`arch-frame:${w}:${h}:${border}:${depth}`, () => {
    const outer = archShape(w, h);
    const hole = new THREE.Path();
    const r = w / 2 - border;
    hole.moveTo(-r, border);
    hole.lineTo(-r, h - w / 2);
    hole.absarc(0, h - w / 2, r, Math.PI, 0, true);
    hole.lineTo(r, border);
    hole.lineTo(-r, border);
    outer.holes.push(hole);
    return new THREE.ExtrudeGeometry(outer, { depth, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
  });

export function Flowers({ palette, position, scale = 1 }: { palette: Palette; position: Vec3; scale?: number }) {
  const mats = useDisposable(
    () => ({
      vase: new THREE.MeshPhysicalMaterial({ color: '#f4ecff', roughness: 0.08, transparent: true, opacity: 0.8, clearcoat: 1 }),
      stem: new THREE.MeshStandardMaterial({ color: '#7fc096', roughness: 0.7 }),
      p0: new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.75 }),
      p1: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }),
      p2: new THREE.MeshStandardMaterial({ color: '#ffd3b6', roughness: 0.75 }),
      p3: new THREE.MeshStandardMaterial({ color: palette.fabric[1], roughness: 0.75 }),
      heart: new THREE.MeshStandardMaterial({ color: '#ffe9a8', roughness: 0.6 }),
    }),
    [palette],
  );
  const petals = [mats.p0, mats.p1, mats.p2, mats.p3];
  const blooms: [number, number, number, number][] = [
    [0, 0.34, 0, 0.045], [-0.06, 0.28, 0.02, 0.04], [0.07, 0.26, -0.02, 0.042], [0.02, 0.22, 0.06, 0.036], [-0.04, 0.2, -0.05, 0.038], [0.09, 0.19, 0.04, 0.034],
  ];
  return (
    <group position={position} scale={scale}>
      <mesh geometry={cylinder(0.05, 0.035, 0.16, 20)} material={mats.vase} position={[0, 0.08, 0]} />
      {blooms.map(([x, y, z, r], i) => (
        <group key={i}>
          <mesh geometry={cylinder(0.003, 0.003, y - 0.1, 5)} material={mats.stem} position={[x * 0.5, 0.1 + (y - 0.1) / 2, z * 0.5]} rotation={[z * 1.2, 0, -x * 1.5]} />
          <mesh geometry={sphere(10)} material={petals[i % petals.length]} position={[x, y, z]} scale={[r, r * 0.65, r]} />
          <mesh geometry={sphere(6)} material={mats.heart} position={[x, y + r * 0.45, z]} scale={r * 0.35} />
        </group>
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={`l${i}`} geometry={sphere(8)} material={mats.stem} position={[Math.cos(i * 2.1) * 0.055, 0.17 + i * 0.01, Math.sin(i * 2.1) * 0.055]} scale={[0.04, 0.012, 0.022]} rotation={[0, -i * 2.1, 0.3]} />
      ))}
    </group>
  );
}

/** Perfume bottles: two silhouettes with gold caps. */
export function Perfume({ m, position, variant = 0 }: { m: WorldMaterials; position: Vec3; variant?: 0 | 1 }) {
  const glass = useDisposable(() => new THREE.MeshPhysicalMaterial({ color: variant ? '#ffd3e6' : '#d9e8ff', roughness: 0.05, transmission: 0, transparent: true, opacity: 0.85, clearcoat: 1 }), [variant]);
  return (
    <group position={position}>
      {variant === 0 ? (
        <>
          <mesh geometry={box(0.07, 0.1, 0.045)} material={glass} position={[0, 0.05, 0]} castShadow />
          <mesh geometry={cylinder(0.014, 0.014, 0.03, 12)} material={m.metal} position={[0, 0.115, 0]} />
        </>
      ) : (
        <>
          <mesh geometry={sphere(18)} material={glass} position={[0, 0.045, 0]} scale={[0.05, 0.05, 0.05]} castShadow />
          <mesh geometry={cylinder(0.012, 0.016, 0.04, 12)} material={m.metal} position={[0, 0.115, 0]} />
          <mesh geometry={sphere(10)} material={m.metal} position={[0, 0.14, 0]} scale={0.018} />
        </>
      )}
    </group>
  );
}

/** A string of warm bulbs hanging between points, as one instanced mesh. */
export function FairyLights({ from, to, sag = 0.35, count = 22, color = '#fff1c9' }: { from: Vec3; to: Vec3; sag?: number; count?: number; color?: string }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useDisposable(() => new THREE.MeshBasicMaterial({ color, toneMapped: false }), [color]);
  const wire = useMemo(() => Array.from({ length: 25 }, (_, i) => pointOnString(from, to, sag, i / 24)), [from, to, sag]);
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      dummy.position.copy(pointOnString(from, to, sag, (i + 0.5) / count));
      dummy.position.y -= 0.02;
      dummy.scale.setScalar(0.028);
      dummy.updateMatrix();
      mesh.current?.setMatrixAt(i, dummy.matrix);
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
  }, [from, to, sag, count]);
  useFrame(({ clock }) => {
    material.color.set(color).multiplyScalar(0.85 + 0.15 * Math.sin(clock.elapsedTime * 2.1));
  });
  return (
    <group>
      <Line points={wire} color="#ffffff" lineWidth={1} transparent opacity={0.7} />
      <instancedMesh ref={mesh} args={[sphere(8), material, count]} frustumCulled={false} />
    </group>
  );
}

const pointOnString = (from: Vec3, to: Vec3, sag: number, t: number) =>
  new THREE.Vector3(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t - Math.sin(Math.PI * t) * sag, from[2] + (to[2] - from[2]) * t);

/** Glossy party balloons on strings that sway gently. */
export function Balloons({ position, colors, seed = 0 }: { position: Vec3; colors: readonly string[]; seed?: number }) {
  const group = useRef<THREE.Group>(null);
  const mats = useDisposable(() => Object.fromEntries(colors.map((c) => [c, lacquer(c, 0.06)])), [colors]);
  const string = useDisposable(() => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 }), []);
  useFrame(({ clock }) => {
    if (group.current) group.current.rotation.z = Math.sin(clock.elapsedTime * 0.7 + seed) * 0.025;
  });
  return (
    <group position={position}>
      <mesh geometry={cylinder(0.05, 0.06, 0.04, 12)} material={string} position={[0, 0.02, 0]} />
      <group ref={group}>
        {colors.map((c, i) => {
          const a = (i / colors.length) * Math.PI * 2 + seed;
          const x = Math.cos(a) * 0.2;
          const z = Math.sin(a) * 0.14;
          const h = 1.7 + (i % 3) * 0.28;
          return (
            <group key={c + i}>
              <mesh geometry={cylinder(0.002, 0.002, h, 4)} material={string} position={[x / 2, h / 2, z / 2]} rotation={[z / h, 0, -x / h]} />
              <mesh geometry={sphere(20)} material={mats[c]} position={[x, h + 0.16, z]} scale={[0.19, 0.23, 0.19]} castShadow />
            </group>
          );
        })}
      </group>
    </group>
  );
}

/** Bunting of pastel stars across the room. */
export function StarGarland({ from, to, colors, sag = 0.3 }: { from: Vec3; to: Vec3; colors: readonly string[]; sag?: number }) {
  const mats = useDisposable(() => Object.fromEntries(colors.map((c) => [c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: 0.18 })])), [colors]);
  const wire = useMemo(() => Array.from({ length: 25 }, (_, i) => pointOnString(from, to, sag, i / 24)), [from, to, sag]);
  const n = 9;
  return (
    <group>
      <Line points={wire} color="#ffffff" lineWidth={1} />
      {Array.from({ length: n }, (_, i) => {
        const p = pointOnString(from, to, sag, (i + 0.5) / n);
        const c = colors[i % colors.length] ?? '#ffffff';
        return <mesh key={i} geometry={star()} material={mats[c]} position={[p.x, p.y - 0.13, p.z]} scale={0.13} rotation={[0, 0, (i % 2 ? 1 : -1) * 0.12]} />;
      })}
    </group>
  );
}

const PUFFS: readonly (readonly [number, number, number])[] = [[0, 0, 0.34], [0.32, -0.04, 0.26], [-0.32, -0.04, 0.27], [0.1, 0.12, 0.26], [-0.55, -0.1, 0.17], [0.6, -0.1, 0.17]];

/** A soft cloud: overlapping white puffs. */
export function Cloud({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  const material = useDisposable(() => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.92, fog: false }), []);
  return (
    <group position={position} scale={scale}>
      {PUFFS.map(([x, y, r], i) => (
        <mesh key={i} geometry={sphere(14)} material={material} position={[x, y, 0]} scale={[r * 1.15, r, r * 0.5]} />
      ))}
    </group>
  );
}

/** Arched window onto a pastel sky, with mullions, a sill, sheer curtains and a plant. */
export function ArchWindow({ m, palette, position, rotationY = 0, width = 1.6, height = 2.7 }: { m: WorldMaterials; palette: Palette; position: Vec3; rotationY?: number; width?: number; height?: number }) {
  const sky = useDisposable(() => gradientTexture([[0, palette.sky.bottom], [0.5, palette.sky.mid], [1, palette.sky.top]]), [palette]);
  const mats = useDisposable(
    () => ({
      pane: new THREE.MeshBasicMaterial({ map: sky, fog: false }),
      sheer: new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, roughness: 1, side: THREE.DoubleSide }),
    }),
    [sky],
  );
  const bar = 0.025;
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh geometry={archPane(width, height)} material={mats.pane} position={[0, 0, 0.005]} />
      <Cloud position={[-0.2, 1.2, 0.02]} scale={0.55} />
      <Cloud position={[0.3, 1.9, 0.02]} scale={0.4} />
      <Cloud position={[0.0, 0.75, 0.02]} scale={0.3} />
      <mesh geometry={archFrame(width + 0.16, height + 0.08, 0.1, 0.1)} material={m.trim} position={[0, -0.02, -0.02]} />
      <mesh geometry={box(bar, height - width / 2, bar)} material={m.trim} position={[0, (height - width / 2) / 2, 0.03]} />
      <mesh geometry={box(width, bar, bar)} material={m.trim} position={[0, height * 0.45, 0.03]} />
      <mesh geometry={box(width + 0.3, 0.06, 0.28)} material={m.lacquerWhite} position={[0, -0.03, 0.12]} castShadow />
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (width / 2 + 0.13), 0, 0.2]}>
          <mesh geometry={box(0.26, height + 0.3, 0.012)} material={mats.sheer} position={[0, (height + 0.3) / 2, 0]} />
          <mesh geometry={box(0.28, height + 0.32, 0.01)} material={velvetOf(m)[side > 0 ? 0 : 1]} position={[side * 0.17, (height + 0.3) / 2, -0.02]} />
        </group>
      ))}
      <mesh geometry={cylinder(0.014, 0.014, width + 0.9, 10)} material={m.metal} position={[0, height + 0.18, 0.2]} rotation={[0, 0, Math.PI / 2]} />
    </group>
  );
}

/** Runway-end backdrop: a glowing arch with velvet curtains, a halo ring and sparkles. */
export function BackdropArch({ m, position }: { m: WorldMaterials; position: Vec3 }) {
  const panelMap = useDisposable(() => gradientTexture([[0, '#ffe3d3'], [0.45, '#ffc9e0'], [1, '#e2d2fb']]), []);
  const mats = useDisposable(() => ({ panel: new THREE.MeshBasicMaterial({ map: panelMap, toneMapped: false }), halo: glow('#fff7fb') }), [panelMap]);
  return (
    <group position={position}>
      <mesh geometry={archPane(3.2, 3.5)} material={mats.panel} position={[-0, 0, -0.06]} />
      <mesh geometry={archFrame(3.4, 3.6, 0.14, 0.2)} material={m.lacquerWhite} position={[0, -0.02, -0.1]} />
      <mesh geometry={torus(0.5, 0.025, 64)} material={mats.halo} position={[0, 2.55, 0]} />
      <mesh geometry={torus(0.78, 0.012, 64)} material={m.metal} position={[0, 2.55, -0.01]} />
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 2.05, 0, 0.1]}>
          <mesh geometry={curtainGeometry(1.0, 3.7, 3)} material={velvetOf(m)[side > 0 ? 1 : 0]} position={[0, 3.8, 0.04]} castShadow={false} receiveShadow />
          <mesh geometry={cylinder(0.012, 0.012, 1.35, 10)} material={m.metal} position={[side * 0.0, 3.82, 0.04]} rotation={[0, 0, Math.PI / 2]} />
          <mesh geometry={sphere(10)} material={m.metal} position={[side * 0.65, 3.82, 0.04]} scale={0.05} />
        </group>
      ))}
      {[[-1.3, 3.1], [1.4, 3.3], [0.9, 2.4], [-0.8, 2.6]].map(([x, y], i) => (
        <mesh key={i} geometry={star()} material={mats.halo} position={[x ?? 0, y ?? 0, 0]} scale={0.07 + (i % 2) * 0.03} />
      ))}
    </group>
  );
}

/** A ring of bulbs as one instanced mesh, for vanity mirrors. */
export function BulbRing({ radius, count, material, position }: { radius: number; count: number; material: THREE.Material; position: Vec3 }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
      dummy.scale.setScalar(0.02);
      dummy.updateMatrix();
      mesh.current?.setMatrixAt(i, dummy.matrix);
    }
    if (mesh.current) mesh.current.instanceMatrix.needsUpdate = true;
  }, [radius, count]);
  return <instancedMesh ref={mesh} args={[sphere(8), material, count]} position={position} frustumCulled={false} />;
}
