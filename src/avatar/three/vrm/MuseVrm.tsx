import { Sparkles } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { VRM } from '@pixiv/three-vrm';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OUTFIT_COLORS, type AvatarLook } from '../../customization/catalog';
import { CHARACTER } from '../../customization/character';
import { useAvatarEngine } from '../../engine/controller';
import { Accessories, GroundShadow, HeldProps } from '../accessories';
import { usePropMaterials } from '../materials';
import { liteSwap, reflectionLod } from '../reflectionLod';
import { computePose, JOINTS, type Expression } from '../poses';
import { showFrame } from '../../world/runway';
import type { ShowSampler } from '../../world/runwayShow';
import { disposeVrm, loadVrm } from './loadVrm';
import { BONES, boneRotation } from './retarget';
import { applyTints } from './tint';
import { DEFAULT_OUTFIT } from '../../../wardrobe/registry';
import type { Outfit } from '../../../wardrobe/types';
import { devOutfitOverride } from '../wardrobe/devOutfit';
import { publishRendered } from '../../rendered';
import { WardrobeRig } from '../wardrobe/rig';
import { resolveWorn } from '../wardrobe/worn';

/** Tint for stand-in parts that no worn item colours (they are hidden then anyway). */
const STAND_IN_COLOUR = OUTFIT_COLORS[0]?.hex ?? '#6d1a30';

export interface MuseVrmProps {
  look: AvatarLook;
  /** What she wears. The wardrobe renderer turns this into meshes, attachments and hidden body regions. */
  outfit?: Outfit;
  reducedMotion: boolean;
  sparkles?: boolean;
  onSelect?: () => void;
  /** Height of the floor she stands on (a raised runway, say). */
  standY?: number;
  /** Cast real shadows (high tier world view only). */
  castShadow?: boolean;
  /** Draw the cheap blob under her feet. Off when real or contact shadows replace it. */
  groundShadow?: boolean;
  /** Draw cheap stand-in materials while a planar reflection pass is running. */
  reflectable?: boolean;
  /** When a runway show is running, where she is and how she moves. */
  performer?: ShowSampler;
}

const ZERO = [0, 0, 0] as const;
const target = new THREE.Quaternion();
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Authored expression channels, as VRM preset weights. */
function expressionWeights(e: Expression, blink: number) {
  return {
    relaxed: clamp01(e.smile * 0.45),
    happy: clamp01((e.smile - 0.6) * 1.6),
    surprised: clamp01(e.browUp * 0.45),
    aa: clamp01(e.mouthOpen * 0.9),
    blink,
  };
}
type Weights = ReturnType<typeof expressionWeights>;

function useVrm(url: string): VRM | null {
  const [vrm, setVrm] = useState<VRM | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let live = true;
    let loaded: VRM | undefined;
    loadVrm(url).then(
      (v) => {
        if (!live) return disposeVrm(v);
        const height = new THREE.Box3().setFromObject(v.scene).getSize(new THREE.Vector3()).y;
        v.scene.scale.setScalar(CHARACTER.height / height);
        loaded = v;
        setVrm(v);
        invalidate();
      },
      (err) => console.error('[muse] character model failed to load', err),
    );
    return () => {
      live = false;
      if (loaded) disposeVrm(loaded);
    };
  }, [url, invalidate]);
  return vrm;
}

/**
 * Scorpio Muse as a VRM character. Animation reads the engine store inside the
 * render loop, so state changes never re-render React. The pose library is
 * authored once and retargeted onto whichever VRM `CHARACTER` points at.
 */
export const MuseVrm = memo(function MuseVrm({ look, outfit = DEFAULT_OUTFIT, reducedMotion, sparkles = true, onSelect, standY = 0, castShadow = false, groundShadow = true, reflectable = false, performer }: MuseVrmProps) {
  const vrm = useVrm(CHARACTER.modelUrl);
  const worn = useMemo(() => resolveWorn(devOutfitOverride() ?? outfit), [outfit]);
  const rig = useMemo(() => (vrm ? new WardrobeRig(vrm) : null), [vrm]);
  useEffect(
    () => () => {
      rig?.dispose();
      if (rig) publishRendered(rig, null);
    },
    [rig],
  );
  const clothColor = worn.find((w) => w.item.asset.kind === 'builtin' && w.item.asset.part === 'onepiece')?.variant.colors[0] ?? STAND_IN_COLOUR;
  const bagColor = worn.find((w) => w.item.slot === 'bag')?.variant.colors[0];
  const m = usePropMaterials(bagColor ?? clothColor);
  const invalidate = useThree((s) => s.invalidate);
  const track = useRef<THREE.Group>(null);
  const root = useRef<THREE.Group>(null);
  const yaw = useRef(0);
  const book = useRef<THREE.Group>(null);
  const tablet = useRef<THREE.Group>(null);
  const sparkle = useRef<THREE.Group>(null);
  const clip = useRef({ state: '', token: -1, start: 0, nextBlink: 2 });
  const face = useRef<Weights>({ relaxed: 0, happy: 0, surprised: 0, aa: 0, blink: 0 });

  useEffect(() => {
    if (!vrm || !rig) return;
    const { colors } = rig.apply(devOutfitOverride() ?? outfit);
    const outfitColor = colors.outfit ?? STAND_IN_COLOUR;
    const shoes = colors.shoes ?? `#${new THREE.Color(outfitColor).multiplyScalar(0.45).getHexString()}`;
    applyTints(vrm.scene, { skin: look.skinTone, hair: look.hairColor, outfit: outfitColor, shoes });
    rig.refreshMakeup();
    publishRendered(rig, rig.rendered);
    invalidate();
  }, [vrm, rig, outfit, look.skinTone, look.hairColor, invalidate]);

  useEffect(() => {
    if (!vrm || !reflectable) return;
    return reflectionLod.register(liteSwap(vrm.scene));
  }, [vrm, reflectable]);

  useEffect(() => {
    vrm?.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = castShadow;
    });
  }, [vrm, castShadow]);

  useFrame(({ clock }, dt) => {
    if (!vrm) return;
    const now = clock.elapsedTime;
    const { state, token } = useAvatarEngine.getState();
    const c = clip.current;
    if (state !== c.state || token !== c.token) Object.assign(c, { state, token, start: now });

    const show = performer?.sample(now, reducedMotion) ?? null;
    const frame = show ? showFrame(show, look.pose, now, reducedMotion) : computePose({ state, style: look.pose, t: now - c.start, clock: now, reducedMotion });
    const k = reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 9);
    const vrm0 = vrm.meta.metaVersion === '0';

    for (const joint of JOINTS) {
      const node = vrm.humanoid.getNormalizedBoneNode(BONES[joint]);
      if (!node) continue;
      node.quaternion.slerp(boneRotation(joint, frame.joints[joint] ?? ZERO, vrm0, target), k);
    }
    if (root.current) {
      root.current.position.y += (frame.lift - root.current.position.y) * k;
      // On the runway she faces her heading exactly; afterwards she swings back by the short way round.
      if (show) yaw.current = show.yaw;
      else {
        const gap = Math.atan2(Math.sin(frame.turn - yaw.current), Math.cos(frame.turn - yaw.current));
        yaw.current += gap * k;
      }
      root.current.rotation.y = yaw.current;
    }
    if (track.current) track.current.position.set(show?.x ?? 0, 0, show?.z ?? 0);

    let blink = 0;
    if (now > c.nextBlink) {
      const phase = (now - c.nextBlink) / 0.14;
      blink = phase < 1 ? Math.sin(phase * Math.PI) : 0;
      if (phase >= 1) c.nextBlink = now + 2.5 + Math.random() * 3;
    }
    const goal = expressionWeights(frame.expression, blink);
    const weights = face.current;
    for (const key of Object.keys(goal) as (keyof Weights)[]) {
      weights[key] = key === 'blink' ? goal.blink : weights[key] + (goal[key] - weights[key]) * k;
      vrm.expressionManager?.setValue(key, weights[key]);
    }
    if (vrm.lookAt) {
      vrm.lookAt.yaw = frame.expression.gazeX * 18;
      vrm.lookAt.pitch = frame.expression.gazeY * 12;
    }

    if (book.current) book.current.visible = frame.prop === 'book';
    if (tablet.current) tablet.current.visible = frame.prop === 'tablet';
    if (sparkle.current) sparkle.current.visible = frame.sparkle;
    // Clamp the step so a long pause (hidden tab, demand loop) cannot fling the spring-bone hair.
    vrm.update(Math.min(dt, 1 / 20));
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

  return (
    <group position={[0, standY, 0]}>
      <group ref={track}>
      <group ref={root} onClick={handleClick} onPointerOver={hover(true)} onPointerOut={hover(false)}>
        {vrm && (
          <>
            <primitive object={vrm.scene} />
            <Accessories vrm={vrm} worn={worn} m={m} />
            <HeldProps vrm={vrm} m={m} bookRef={book} tabletRef={tablet} />
          </>
        )}
      </group>
      {groundShadow && <GroundShadow />}
      {sparkles && (
        <group ref={sparkle} visible={false}>
          <Sparkles count={40} scale={[1.2, 2, 1.2]} position={[0, 1, 0]} size={4} speed={0.6} color="#f3c9ff" />
        </group>
      )}
      </group>
    </group>
  );
});
