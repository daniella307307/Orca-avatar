import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { box, cylinder, sphere, torus } from '../../three/geometry';
import { useDisposable } from '../../three/useDisposable';
import type { Palette } from '../palettes';
import { Perfume, Flowers } from './Decor';
import { lacquer, velvetOf, type WorldMaterials } from './materials';
import type { Vec3 } from './kit';

interface Placed {
  position: Vec3;
  rotationY?: number;
}

type Kit = { m: WorldMaterials; palette: Palette };

/** A velvet sofa with scatter cushions. Faces +Z before rotation. */
export function Sofa({ m, position, rotationY = 0 }: Placed & Pick<Kit, 'm'>) {
  const [pink, lilac, blue, peach] = velvetOf(m);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <RoundedBox args={[1.9, 0.26, 0.85]} radius={0.08} smoothness={3} position={[0, 0.3, 0]} material={lilac} castShadow receiveShadow />
      <RoundedBox args={[1.9, 0.62, 0.22]} radius={0.1} smoothness={3} position={[0, 0.62, -0.32]} material={lilac} castShadow receiveShadow />
      {[-0.95, 0.95].map((x) => (
        <RoundedBox key={x} args={[0.2, 0.5, 0.85]} radius={0.09} smoothness={3} position={[x, 0.5, 0]} material={lilac} castShadow />
      ))}
      {[-0.45, 0.45].map((x) => (
        <RoundedBox key={x} args={[0.82, 0.16, 0.62]} radius={0.07} smoothness={3} position={[x, 0.5, 0.06]} material={pink} castShadow />
      ))}
      <RoundedBox args={[0.38, 0.38, 0.12]} radius={0.05} smoothness={3} position={[-0.6, 0.78, 0.0]} rotation={[-0.25, 0.3, 0.1]} material={peach} castShadow />
      <RoundedBox args={[0.34, 0.34, 0.12]} radius={0.05} smoothness={3} position={[0.62, 0.76, 0.02]} rotation={[-0.25, -0.2, -0.1]} material={blue} castShadow />
      {[-0.82, 0.82].map((x) => (
        <mesh key={x} geometry={cylinder(0.025, 0.02, 0.16, 8)} material={m.metal} position={[x, 0.08, 0.3]} />
      ))}
      {[-0.82, 0.82].map((x) => (
        <mesh key={`b${x}`} geometry={cylinder(0.025, 0.02, 0.16, 8)} material={m.metal} position={[x, 0.08, -0.3]} />
      ))}
    </group>
  );
}

export function Pouf({ m, position, color = 0 }: { m: WorldMaterials; position: Vec3; color?: 0 | 1 | 2 | 3 }) {
  return (
    <group position={position}>
      <mesh geometry={cylinder(0.27, 0.3, 0.36, 32)} material={velvetOf(m)[color]} position={[0, 0.18, 0]} castShadow receiveShadow />
      <mesh geometry={torus(0.29, 0.03, 32)} material={velvetOf(m)[color]} position={[0, 0.01, 0]} rotation={[Math.PI / 2, 0, 0]} />
      <mesh geometry={cylinder(0.2, 0.27, 0.06, 32)} material={velvetOf(m)[color]} position={[0, 0.38, 0]} />
    </group>
  );
}

export function RoundRug({ m, position, radius, tint }: { m: WorldMaterials; position: Vec3; radius: number; tint?: 0 | 1 | 2 | 3 }) {
  return (
    <group position={position}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} material={tint === undefined ? m.rug : velvetOf(m)[tint]} receiveShadow>
        <circleGeometry args={[radius, 64]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} material={m.white}>
        <ringGeometry args={[radius * 0.78, radius * 0.82, 64]} />
      </mesh>
    </group>
  );
}

/** A small round side table. */
export function SideTable({ m, position, children }: { m: WorldMaterials; position: Vec3; children?: React.ReactNode }) {
  return (
    <group position={position}>
      <mesh geometry={cylinder(0.25, 0.25, 0.03, 32)} material={m.lacquerWhite} position={[0, 0.55, 0]} castShadow receiveShadow />
      <mesh geometry={cylinder(0.02, 0.02, 0.54, 8)} material={m.metal} position={[0, 0.27, 0]} />
      <mesh geometry={cylinder(0.17, 0.19, 0.025, 32)} material={m.metal} position={[0, 0.012, 0]} />
      <group position={[0, 0.565, 0]}>{children}</group>
    </group>
  );
}

const GARMENT_HEIGHTS = [0.95, 0.8, 1.05, 0.7, 0.9, 1.0, 0.75, 0.88];

/** An open clothing rail: hangers carrying abstract pastel garment shapes, plus a folded-stack shelf. */
export function WardrobeWall({ m, palette, position, rotationY = 0 }: Placed & Kit) {
  const fabrics = velvetOf(m);
  const hanger = useDisposable(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }), []);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* rail */}
      {[-0.95, 0.95].map((x) => (
        <mesh key={x} geometry={cylinder(0.02, 0.02, 1.75, 10)} material={m.metal} position={[x, 0.875, 0]} castShadow />
      ))}
      <mesh geometry={cylinder(0.018, 0.018, 1.9, 10)} material={m.metal} position={[0, 1.6, 0]} rotation={[0, 0, Math.PI / 2]} />
      {[-0.95, 0.95].map((x) => (
        <mesh key={`f${x}`} geometry={box(0.06, 0.03, 0.5)} material={m.metal} position={[x, 0.015, 0]} />
      ))}
      {GARMENT_HEIGHTS.map((h, i) => {
        const x = -0.78 + i * 0.22;
        const material = fabrics[i % 4];
        const dress = i % 3 !== 1;
        return (
          <group key={i} position={[x, 1.6, 0]} rotation={[0, (i % 2 ? 1 : -1) * 0.12, 0]}>
            <mesh geometry={box(0.3, 0.012, 0.012)} material={hanger} position={[0, -0.04, 0]} rotation={[0, 0, 0.35]} />
            <mesh geometry={cylinder(dress ? 0.07 : 0.1, dress ? 0.17 : 0.11, h, 14)} material={material} position={[0, -0.07 - h / 2, 0]} scale={[0.5, 1, 1]} castShadow />
            {dress && <mesh geometry={cylinder(0.15, 0.19, 0.04, 14)} material={m.white} position={[0, -0.07 - h * 0.58, 0]} scale={[0.5, 1, 1]} />}
          </group>
        );
      })}
      {/* shelf above with folded stacks and a basket */}
      <mesh geometry={box(2.0, 0.04, 0.42)} material={m.lacquerWhite} position={[0, 2.1, -0.04]} castShadow />
      {fabrics.map((_, i) => (
        <group key={i} position={[-0.7 + i * 0.4, 2.12, -0.04]}>
          {[0, 1, 2, 3].slice(0, 2 + (i % 3)).map((n) => (
            <mesh key={n} geometry={box(0.3, 0.06, 0.26)} material={fabrics[(i + n) % 4]} position={[0, 0.03 + n * 0.062, 0]} rotation={[0, (n - 1) * 0.04, 0]} castShadow />
          ))}
        </group>
      ))}
      <mesh geometry={cylinder(0.14, 0.12, 0.2, 18)} material={lacquerBasket(palette)} position={[0.88, 2.24, -0.04]} />
      {/* shoe cubbies under the rail */}
      <mesh geometry={box(1.9, 0.03, 0.4)} material={m.lacquerWhite} position={[0, 0.12, 0]} />
    </group>
  );
}

const basketCache = new Map<string, THREE.Material>();
function lacquerBasket(palette: Palette) {
  let mat = basketCache.get(palette.accentSoft);
  if (!mat) basketCache.set(palette.accentSoft, (mat = new THREE.MeshStandardMaterial({ color: palette.accentSoft, roughness: 0.9 })));
  return mat;
}

const SHOE_COLORS = ['#f7a1c4', '#d9c8f5', '#cfe6ff', '#ffd6bd', '#ffffff', '#f7a1c4'];
const BAG_COLORS = ['#ffd6bd', '#d9c8f5', '#ffc6dd', '#cfe6ff'];

/** Four-tier shelf unit holding heels on the upper tiers and handbags below. Faces +Z before rotation. */
export function ShoeBagShelf({ m, palette, position, rotationY = 0 }: Placed & Kit) {
  const shoeMats = useDisposable(() => Object.fromEntries(SHOE_COLORS.map((c) => [c, lacquer(c, 0.15)])), []);
  const bagMats = useDisposable(() => Object.fromEntries(BAG_COLORS.map((c) => [c, lacquer(c, 0.3)])), []);
  const tiers = [0.1, 0.68, 1.26, 1.84];
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {[-0.7, 0.7].map((x) => (
        <mesh key={x} geometry={box(0.04, 2.0, 0.4)} material={m.lacquerWhite} position={[x, 1.0, 0]} castShadow receiveShadow />
      ))}
      <mesh geometry={box(1.44, 0.8, 0.02)} material={m.lacquerPink} position={[0, 1.0 + 0.1, -0.2]} scale={[1, 1.3, 1]} />
      {tiers.map((y) => (
        <mesh key={y} geometry={box(1.44, 0.035, 0.4)} material={m.lacquerWhite} position={[0, y, 0]} receiveShadow castShadow />
      ))}
      <mesh geometry={box(1.5, 0.045, 0.44)} material={m.metal} position={[0, 2.02, 0]} />
      {/* heels on the two upper tiers */}
      {[tiers[2] ?? 0, tiers[3] ?? 0].map((y, row) =>
        SHOE_COLORS.map((c, i) => (
          <Heel key={`${row}${i}`} material={shoeMats[c]!} metalMat={m.metal} position={[-0.54 + i * 0.215, y + 0.018, 0.02]} rotationY={0.3 - (i % 2) * 0.6} />
        )),
      )}
      {/* handbags */}
      {BAG_COLORS.map((c, i) => (
        <Bag key={c} material={bagMats[c]!} metalMat={m.metal} position={[-0.5 + i * 0.34, (tiers[1] ?? 0) + 0.018, 0]} scale={0.9 + (i % 2) * 0.12} />
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={i} geometry={box(0.34, 0.14, 0.26)} material={velvetOf(m)[(i + 1) % 4]} position={[-0.45 + i * 0.45, (tiers[0] ?? 0) + 0.09, 0]} castShadow />
      ))}
      <Flowers position={[0.5, (tiers[3] ?? 0) + 0.02, 0.0]} palette={palette} scale={0.7} />
    </group>
  );
}

function Heel({ material, metalMat, position, rotationY }: { material: THREE.Material; metalMat: THREE.Material; position: Vec3; rotationY: number }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={0.95}>
      <mesh geometry={box(0.07, 0.014, 0.2)} material={material} position={[0, 0.095, 0.0]} rotation={[-0.35, 0, 0]} castShadow />
      <mesh geometry={box(0.075, 0.07, 0.07)} material={material} position={[0, 0.045, -0.085]} />
      <mesh geometry={box(0.07, 0.04, 0.09)} material={material} position={[0, 0.045 + 0.05, 0.065]} rotation={[0.2, 0, 0]} />
      <mesh geometry={cylinder(0.008, 0.01, 0.09, 8)} material={metalMat} position={[0, 0.045, -0.095]} />
    </group>
  );
}

function Bag({ material, metalMat, position, scale = 1 }: { material: THREE.Material; metalMat: THREE.Material; position: Vec3; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <RoundedBox args={[0.26, 0.2, 0.1]} radius={0.04} smoothness={3} position={[0, 0.1, 0]} material={material} castShadow />
      <mesh geometry={torus(0.07, 0.009, 18)} material={metalMat} position={[0, 0.22, 0]} scale={[1, 1, 1]} />
      <mesh geometry={box(0.04, 0.03, 0.012)} material={metalMat} position={[0, 0.17, 0.052]} />
    </group>
  );
}

/** A console with flowers, perfume and a stack of books, for the corner by the vanity. */
export function Console({ m, palette, position, rotationY = 0 }: Placed & Kit) {
  const [pink, lilac, blue, peach] = velvetOf(m);
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh geometry={box(1.1, 0.045, 0.38)} material={m.lacquerWhite} position={[0, 0.8, 0]} castShadow receiveShadow />
      <mesh geometry={box(1.0, 0.03, 0.34)} material={m.lacquerWhite} position={[0, 0.25, 0]} receiveShadow />
      {[-0.5, 0.5].map((x) => (
        <mesh key={x} geometry={box(0.035, 0.8, 0.3)} material={m.metal} position={[x, 0.4, 0]} />
      ))}
      <Flowers position={[-0.32, 0.82, 0]} palette={palette} />
      <Perfume m={m} position={[0.05, 0.82, 0.04]} />
      <Perfume m={m} position={[0.2, 0.82, -0.02]} variant={1} />
      {[pink, blue, lilac].map((c, i) => (
        <mesh key={i} geometry={box(0.2 - i * 0.02, 0.035, 0.15)} material={c} position={[0.38, 0.84 + i * 0.036, 0.02]} rotation={[0, i * 0.2, 0]} />
      ))}
      <mesh geometry={sphere(14)} material={peach} scale={0.05} position={[0.38, 0.97, 0.02]} />
    </group>
  );
}
