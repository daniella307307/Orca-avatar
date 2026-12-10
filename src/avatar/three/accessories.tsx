import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { createPortal, useFrame } from '@react-three/fiber';
import { useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import type { AttachmentModel } from '../../wardrobe/types';
import type { Worn } from './wardrobe/worn';
import { box, sphere, star, torus, shadowTexture } from './geometry';
import type { PropMaterials } from './materials';
import { useDisposable } from './useDisposable';

type Vec3 = [number, number, number];

/**
 * Where each attachment sits on the VRM rig, in the bone's local frame
 * (+Z forward, +X her left, Y up). Fitted to the stand-in's measured bones;
 * re-check them when you swap in your own model. Pieces are authored for a hanging arm, so
 * arm anchors turn them to follow the T-pose bone axis.
 */
interface Anchor {
  bone: VRMHumanBoneName;
  position: Vec3;
  rotation?: Vec3;
  scale?: number;
}

const ARM_DOWN_L: Vec3 = [0, 0, Math.PI / 2];
const ARM_DOWN_R: Vec3 = [0, 0, -Math.PI / 2];

const ANCHORS = {
  hoops: { bone: 'head', position: [0, -0.04, 0], scale: 0.8 },
  sunglasses: { bone: 'head', position: [0, -0.06, -0.025], scale: 1.15 },
  halo: { bone: 'head', position: [0, -0.03, 0], scale: 1.2 },
  pendant: { bone: 'upperChest', position: [0, -0.076, 0.03] },
  props: { bone: 'chest', position: [0, -0.08, 0], scale: 0.85 },
  cuffL: { bone: 'leftHand', position: [-0.005, 0, 0], rotation: ARM_DOWN_L, scale: 0.85 },
  cuffR: { bone: 'rightHand', position: [0.005, 0, 0], rotation: ARM_DOWN_R, scale: 0.85 },
  bag: { bone: 'leftLowerArm', position: [0.02, 0, 0], rotation: ARM_DOWN_L, scale: 0.9 },
} satisfies Record<string, Anchor>;

/** Mounts children on a bone. VRM 0.x rigs face backwards in bone space, so they get a half turn. */
function OnBone({ vrm, anchor, children }: { vrm: VRM; anchor: Anchor; children: ReactNode }) {
  const node = vrm.humanoid.getNormalizedBoneNode(anchor.bone);
  if (!node) return null;
  const flip = vrm.meta.metaVersion === '0' ? Math.PI : 0;
  return createPortal(
    <group rotation={[0, flip, 0]}>
      <group position={anchor.position} rotation={anchor.rotation} scale={anchor.scale ?? 1}>
        {children}
      </group>
    </group>,
    node,
  );
}

/** Code-built attachments the outfit asks for, one entry per distinct model. */
const attachmentModels = (worn: readonly Worn[]): Set<AttachmentModel> => {
  const out = new Set<AttachmentModel>();
  for (const w of worn) if (w.item.asset.kind === 'attachment') out.add(w.item.asset.model);
  return out;
};

export function Accessories({ vrm, worn, m }: { vrm: VRM; worn: readonly Worn[]; m: PropMaterials }) {
  const models = attachmentModels(worn);
  return (
    <>
      {models.has('gold-hoops') && (
        <OnBone vrm={vrm} anchor={ANCHORS.hoops}>
          <Hoops m={m} />
        </OnBone>
      )}
      {models.has('sunglasses') && (
        <OnBone vrm={vrm} anchor={ANCHORS.sunglasses}>
          <Sunglasses m={m} />
        </OnBone>
      )}
      {models.has('star-halo') && (
        <OnBone vrm={vrm} anchor={ANCHORS.halo}>
          <StarHalo m={m} />
        </OnBone>
      )}
      {models.has('scorpio-pendant') && (
        <OnBone vrm={vrm} anchor={ANCHORS.pendant}>
          <Pendant m={m} />
        </OnBone>
      )}
      {models.has('star-cuffs') && (
        <>
          <OnBone vrm={vrm} anchor={ANCHORS.cuffL}>
            <Cuff m={m} />
          </OnBone>
          <OnBone vrm={vrm} anchor={ANCHORS.cuffR}>
            <Cuff m={m} />
          </OnBone>
        </>
      )}
      {models.has('handbag') && (
        <OnBone vrm={vrm} anchor={ANCHORS.bag}>
          <Handbag m={m} />
        </OnBone>
      )}
    </>
  );
}

export function HeldProps({ vrm, m, bookRef, tabletRef }: { vrm: VRM; m: PropMaterials; bookRef: RefObject<THREE.Group | null>; tabletRef: RefObject<THREE.Group | null> }) {
  return (
    <OnBone vrm={vrm} anchor={ANCHORS.props}>
      <group ref={bookRef} visible={false} position={[0, -0.04, 0.27]} rotation={[-0.75, 0, 0]}>
        <mesh geometry={box(0.2, 0.14, 0.022)} material={m.outfitDeep} />
        <mesh geometry={box(0.19, 0.13, 0.024)} material={m.paper} position={[0, 0, 0.002]} />
        <mesh geometry={box(0.004, 0.14, 0.026)} material={m.gold} />
      </group>
      <group ref={tabletRef} visible={false} position={[0, -0.17, 0.3]} rotation={[-1.05, 0, 0]}>
        <mesh geometry={box(0.28, 0.18, 0.004)} material={m.glow} />
        <mesh geometry={box(0.29, 0.005, 0.006)} material={m.gem} position={[0, 0.09, 0]} />
      </group>
    </OnBone>
  );
}

export function GroundShadow() {
  const material = useDisposable(() => new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }), []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} material={material}>
      <planeGeometry args={[0.9, 0.9]} />
    </mesh>
  );
}

function Pendant({ m }: { m: PropMaterials }) {
  return (
    <group>
      <mesh geometry={torus(0.06, 0.0025, 24)} material={m.gold} position={[0, 0.17, 0.02]} rotation={[Math.PI / 2 - 0.35, 0, 0]} scale={[1, 0.85, 1]} />
      <mesh geometry={star()} material={m.gem} scale={0.014} position={[0, 0.132, 0.1]} />
    </group>
  );
}

function Hoops({ m }: { m: PropMaterials }) {
  return (
    <>
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={torus(0.016, 0.0025, 20)} material={m.gold} position={[side * 0.1, 0.06, 0.005]} rotation={[0, Math.PI / 2, 0]} />
      ))}
    </>
  );
}

function Cuff({ m }: { m: PropMaterials }) {
  return (
    <group>
      <mesh geometry={torus(0.027, 0.005, 20)} material={m.gold} rotation={[Math.PI / 2, 0, 0]} />
      <mesh geometry={star()} material={m.gem} scale={0.008} position={[0, 0, 0.028]} />
    </group>
  );
}

function Handbag({ m }: { m: PropMaterials }) {
  return (
    <group position={[0.045, -0.05, 0]}>
      <mesh geometry={torus(0.05, 0.004, 20)} material={m.gold} rotation={[0, Math.PI / 2, 0]} scale={[1, 1, 0.8]} />
      <mesh geometry={box(0.03, 0.09, 0.13)} material={m.outfitDeep} position={[0.01, -0.08, 0]} />
      <mesh geometry={box(0.034, 0.012, 0.03)} material={m.gold} position={[0.01, -0.045, 0]} />
    </group>
  );
}

function Sunglasses({ m }: { m: PropMaterials }) {
  return (
    <group position={[0, 0.108, 0.1]}>
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={sphere(16)} material={m.glass} scale={[0.028, 0.019, 0.006]} position={[side * 0.039, 0, 0.004]} rotation={[0, 0, side * -0.25]} />
      ))}
      <mesh geometry={box(0.02, 0.003, 0.003)} material={m.gold} position={[0, 0.004, 0.006]} />
    </group>
  );
}

function StarHalo({ m }: { m: PropMaterials }) {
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
