import { Sparkles } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { memo, useRef } from 'react';
import * as THREE from 'three';
import type { AvatarLook } from '../../customization/catalog';
import { useAvatarEngine } from '../../engine/controller';
import { computePose, JOINTS, type Joint } from '../poses';
import { useDisposable } from '../useDisposable';
import { Face, type FaceHandle } from './Face';
import { box, capsule, lathe, sphere, shadowTexture } from './geometry';
import { Hair } from './Hair';
import { useMuseMaterials, type MuseMaterials } from './materials';
import { BODY, PROFILES, TORSO_DEPTH } from './proportions';
import {
  ChestWear, covered, Cuff, FOOT_PITCH, Handbag, HEEL_LIFT, HipsWear, Hoops, KneeWear, Pendant, Shoe, StarHalo, Sunglasses, type Segment,
} from './Wardrobe';

export interface MuseFigureProps {
  look: AvatarLook;
  segments: number;
  reducedMotion: boolean;
  sparkles?: boolean;
  onSelect?: () => void;
}

type JointRefs = Partial<Record<Joint, THREE.Group>>;

const ZERO = [0, 0, 0] as const;

/**
 * Scorpio Muse: a stylised, fully procedural figure on a 17-joint rig.
 * Animation reads the engine store inside the render loop, so state changes
 * never re-render React. Swap this component for a GLB/VRM loader to ship an
 * authored character; nothing else in the avatar system changes.
 */
export const MuseFigure = memo(function MuseFigure({ look, segments: s, reducedMotion, sparkles = true, onSelect }: MuseFigureProps) {
  const m = useMuseMaterials(look);
  const joints = useRef<JointRefs>({});
  const root = useRef<THREE.Group>(null);
  const face = useRef<FaceHandle>(null);
  const book = useRef<THREE.Group>(null);
  const tablet = useRef<THREE.Group>(null);
  const sparkle = useRef<THREE.Group>(null);
  const clip = useRef({ state: '', token: -1, start: 0, nextBlink: 2 });
  const pitch = FOOT_PITCH[look.shoes];
  const heel = HEEL_LIFT[look.shoes];

  const bind = (name: Joint) => (g: THREE.Group | null) => {
    if (g) joints.current[name] = g;
  };
  const mat = (segment: Segment) => (covered(look.outfit, segment) ? m.outfit : m.skin);

  useFrame(({ clock }, dt) => {
    const now = clock.elapsedTime;
    const { state, token } = useAvatarEngine.getState();
    const c = clip.current;
    if (state !== c.state || token !== c.token) Object.assign(c, { state, token, start: now });

    const frame = computePose({ state, style: look.pose, t: now - c.start, clock: now, reducedMotion });
    const k = reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 9);

    for (const name of JOINTS) {
      const g = joints.current[name];
      if (!g) continue;
      const [x, y, z] = frame.joints[name] ?? ZERO;
      const extra = name === 'ankleL' || name === 'ankleR' ? pitch : 0;
      g.rotation.x += (x + extra - g.rotation.x) * k;
      g.rotation.y += (y - g.rotation.y) * k;
      g.rotation.z += (z - g.rotation.z) * k;
    }
    if (root.current) {
      root.current.position.y += (heel + frame.lift - root.current.position.y) * k;
      root.current.rotation.y = frame.turn;
    }

    let blink = 0;
    if (now > c.nextBlink) {
      const phase = (now - c.nextBlink) / 0.14;
      blink = phase < 1 ? Math.sin(phase * Math.PI) : 0;
      if (phase >= 1) c.nextBlink = now + 2.5 + Math.random() * 3;
    }
    face.current?.apply(frame.expression, blink, k);
    if (book.current) book.current.visible = frame.prop === 'book';
    if (tablet.current) tablet.current.visible = frame.prop === 'tablet';
    if (sparkle.current) sparkle.current.visible = frame.sparkle;
  });

  const handleClick = onSelect
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelect();
      }
    : undefined;
  const hover = (on: boolean) => () => {
    if (onSelect) document.body.style.cursor = on ? 'pointer' : '';
  };

  const arm = (side: 1 | -1) => {
    const L = side === 1;
    return (
      <group ref={bind(L ? 'shoulderL' : 'shoulderR')} position={[side * BODY.shoulder[0], BODY.shoulder[1], 0]}>
        <mesh geometry={sphere(s)} material={mat('upperChest')} scale={0.048} />
        <mesh geometry={lathe('upperArm', PROFILES.upperArm, s)} material={mat('upperArm')} />
        <group ref={bind(L ? 'elbowL' : 'elbowR')} position={[0, -BODY.upperArm, 0]}>
          <mesh geometry={sphere(s)} material={mat('forearm')} scale={0.034} />
          <mesh geometry={lathe('forearm', PROFILES.forearm, s)} material={mat('forearm')} />
          {look.jewelry.includes('star-cuffs') && <Cuff m={m} />}
          {L && look.accessory === 'handbag' && <Handbag m={m} />}
          <group ref={bind(L ? 'wristL' : 'wristR')} position={[0, -BODY.forearm, 0]}>
            <Hand side={side} m={m} segments={s} />
          </group>
        </group>
      </group>
    );
  };

  const leg = (side: 1 | -1) => {
    const L = side === 1;
    return (
      <group ref={bind(L ? 'hipL' : 'hipR')} position={[side * BODY.hip[0], BODY.hip[1], 0]}>
        <mesh geometry={lathe('thigh', PROFILES.thigh, s)} material={mat('thigh')} />
        <group ref={bind(L ? 'kneeL' : 'kneeR')} position={[0, -BODY.thigh, 0]}>
          <mesh geometry={sphere(s)} material={mat('shin')} scale={0.05} />
          <mesh geometry={lathe('shin', PROFILES.shin, s)} material={mat('shin')} />
          <KneeWear look={look} m={m} segments={s} />
          <group ref={bind(L ? 'ankleL' : 'ankleR')} position={[0, -BODY.shin, 0]}>
            <Shoe shoes={look.shoes} m={m} segments={s} />
          </group>
        </group>
      </group>
    );
  };

  return (
    <group>
      <group ref={root} onClick={handleClick} onPointerOver={hover(true)} onPointerOut={hover(false)}>
        <group ref={bind('hips')} position={[0, BODY.hipsY, 0]}>
          <mesh geometry={lathe('pelvis', PROFILES.pelvis, s, TORSO_DEPTH + 0.04)} material={mat('pelvis')} />
          {[-1, 1].map((side) => (
            <mesh key={side} geometry={sphere(s)} material={mat('pelvis')} scale={[0.085, 0.08, 0.075]} position={[side * 0.068, -0.055, -0.05]} />
          ))}
          <HipsWear look={look} m={m} segments={s} />
          {leg(1)}
          {leg(-1)}
          <group ref={bind('spine')} position={[0, BODY.spine[1], 0]}>
            <mesh geometry={lathe('waist', PROFILES.waist, s, TORSO_DEPTH)} material={mat('waist')} />
            <group ref={bind('chest')} position={[0, BODY.chest[1], 0]}>
              <mesh geometry={lathe('upperChest', PROFILES.upperChest, s, TORSO_DEPTH)} material={mat('upperChest')} />
              {[-1, 1].map((side) => (
                <mesh key={side} geometry={sphere(s)} material={mat('bust')} scale={[0.068, 0.062, 0.05]} position={[side * 0.06, 0.055, 0.066]} rotation={[0, side * 0.3, 0]} />
              ))}
              <ChestWear look={look} m={m} segments={s} />
              {look.jewelry.includes('scorpio-pendant') && <Pendant m={m} />}
              <Props m={m} bookRef={book} tabletRef={tablet} />
              {arm(1)}
              {arm(-1)}
              <group ref={bind('neck')} position={[0, BODY.neck[1], 0]}>
                <mesh geometry={capsule(0.034, 0.07, s)} material={m.skin} position={[0, 0.03, 0]} />
                <group ref={bind('head')} position={[0, BODY.head[1], 0]} scale={1.07}>
                  <mesh geometry={sphere(s)} material={m.skin} scale={[0.096, 0.118, 0.1]} position={[0, 0.1, 0]} />
                  <Face ref={face} m={m} segments={s} />
                  <Hair style={look.hair} m={m} segments={s} />
                  {look.jewelry.includes('gold-hoops') && <Hoops m={m} />}
                  {look.accessory === 'sunglasses' && <Sunglasses m={m} />}
                  {look.accessory === 'star-halo' && <StarHalo m={m} />}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
      <Shadow />
      {sparkles && (
        <group ref={sparkle} visible={false}>
          <Sparkles count={40} scale={[1.2, 2, 1.2]} position={[0, 1, 0]} size={4} speed={0.6} color="#f3c9ff" />
        </group>
      )}
    </group>
  );
});

function Hand({ side, m, segments: s }: { side: 1 | -1; m: MuseMaterials; segments: number }) {
  return (
    <group>
      <mesh geometry={sphere(s)} material={m.skin} scale={[0.026, 0.05, 0.016]} position={[0, -0.045, 0.004]} />
      <mesh geometry={capsule(0.008, 0.03, 8)} material={m.skin} position={[side * -0.012, -0.03, 0.02]} rotation={[0.6, 0, side * 0.3]} />
    </group>
  );
}

function Props({ m, bookRef, tabletRef }: { m: MuseMaterials; bookRef: React.RefObject<THREE.Group | null>; tabletRef: React.RefObject<THREE.Group | null> }) {
  return (
    <>
      <group ref={bookRef} visible={false} position={[0, -0.04, 0.27]} rotation={[-0.75, 0, 0]}>
        <mesh geometry={box(0.2, 0.14, 0.022)} material={m.outfitDeep} />
        <mesh geometry={box(0.19, 0.13, 0.024)} material={m.paper} position={[0, 0, 0.002]} />
        <mesh geometry={box(0.004, 0.14, 0.026)} material={m.gold} />
      </group>
      <group ref={tabletRef} visible={false} position={[0, -0.17, 0.3]} rotation={[-1.05, 0, 0]}>
        <mesh geometry={box(0.28, 0.18, 0.004)} material={m.glow} />
        <mesh geometry={box(0.29, 0.005, 0.006)} material={m.gem} position={[0, 0.09, 0]} />
      </group>
    </>
  );
}

function Shadow() {
  const material = useDisposable(() => new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }), []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} material={material}>
      <planeGeometry args={[0.9, 0.9]} />
    </mesh>
  );
}
