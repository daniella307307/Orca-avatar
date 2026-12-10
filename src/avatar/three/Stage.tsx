import { PerspectiveCamera, View } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import { MeshBasicMaterial, NeutralToneMapping, NoBlending, PerspectiveCamera as PerspectiveCameraImpl, Vector3 } from 'three';
import { activityBus } from '../../activity/bus';
import { useMusePreferences } from '../customization/preferences';
import { detectQuality, usePageVisible, usePrefersReducedMotion, type QualitySettings } from './capabilities';
import type { ShowSampler } from '../world/runwayShow';
import { MuseVrm } from './vrm/MuseVrm';
import { useDisposable } from './useDisposable';
import { useViewRegistry } from './viewRegistry';
import { useCloset } from '../../wardrobe/closet';
import type { Outfit } from '../../wardrobe/types';

const quality: QualitySettings = detectQuality();

/**
 * The one WebGL context. Fixed behind the floating layer and above page
 * content; every avatar view is scissored into it. The render loop stops when
 * no view is mounted or the tab is hidden.
 */
export default function MuseCanvas() {
  const hero = useViewRegistry((s) => s.hero);
  const mini = useViewRegistry((s) => s.mini);
  const visible = usePageVisible();
  const fullRate = hero > 0 && quality.tier !== 'low';
  const frameloop = !visible || hero + mini === 0 ? 'never' : fullRate ? 'always' : 'demand';
  const eventSource = useMemo(() => document.getElementById('root') ?? undefined, []);
  return (
    <Canvas
      className="muse-canvas"
      dpr={quality.dpr}
      shadows={quality.shadows === 'soft' ? 'soft' : false}
      frameloop={frameloop}
      eventSource={eventSource}
      eventPrefix="client"
      // Neutral tone mapping keeps pastels pastel; ACES greys them out.
      gl={{ antialias: quality.tier !== 'low', alpha: true, powerPreference: 'high-performance', toneMapping: NeutralToneMapping }}
      onCreated={({ gl }) => {
        // Dev-only handle for profiling draw calls: window.__orcaRenderer.info
        if (import.meta.env.DEV) (window as unknown as { __orcaRenderer: unknown }).__orcaRenderer = gl;
      }}
      // Must match --z-muse-canvas in tokens.css: above floating chrome, below drawers and modals.
      style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 45 }}
    >
      <View.Port />
      {frameloop === 'demand' && <FrameCap fps={quality.idleFps} />}
    </Canvas>
  );
}

/** Drives a 'demand' render loop at a fixed, lower rate. */
function FrameCap({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const id = setInterval(() => invalidate(), 1000 / fps);
    return () => clearInterval(id);
  }, [fps, invalidate]);
  return null;
}

export type Framing = 'portrait' | 'full' | 'world';

const CAMERAS: Record<Framing, { position: [number, number, number]; target: [number, number, number]; fov: number }> = {
  portrait: { position: [0, 1.66, 1.0], target: [0, 1.62, 0], fov: 26 },
  full: { position: [0, 0.98, 3.75], target: [0, 0.9, 0], fov: 28 },
  world: { position: [0.35, 1.3, 3.7], target: [0, 0.85, 0], fov: 34 },
};

function FramedCamera({ framing }: { framing: Framing }) {
  const camera = useRef<THREE.PerspectiveCamera>(null);
  const { position, target, fov } = CAMERAS[framing];
  useLayoutEffect(() => camera.current?.lookAt(...target), [target]);
  return <PerspectiveCamera ref={camera} makeDefault position={position} fov={fov} near={0.05} far={60} />;
}

function StudioLights() {
  return (
    <>
      <hemisphereLight args={['#fff0fb', '#cdb8e8', 0.9]} />
      <directionalLight position={[2.5, 4, 3]} intensity={2.1} color="#fff0e6" />
      <directionalLight position={[-3, 2.5, -2.5]} intensity={2.2} color="#c9a8ff" />
      <pointLight position={[0, 1.6, 1.4]} intensity={0.6} color="#ffd1e8" distance={4} />
    </>
  );
}

/**
 * WebGL ignores CSS border-radius, so round views erase their own corners: a
 * camera-facing ring drawn last that writes fully transparent pixels.
 */
function CircleMask() {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useDisposable(
    () => new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, blending: NoBlending, depthTest: false, depthWrite: false }),
    [],
  );
  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m || !(camera instanceof PerspectiveCameraImpl)) return;
    const distance = camera.near * 2;
    m.position.copy(camera.position).add(camera.getWorldDirection(direction).multiplyScalar(distance));
    m.quaternion.copy(camera.quaternion);
    m.scale.setScalar(distance * Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect));
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={1000} frustumCulled={false}>
      <ringGeometry args={[1, 40, 64]} />
    </mesh>
  );
}
const direction = new Vector3();

export interface MuseViewProps {
  framing: Framing;
  className?: string;
  /** Extra scene content, e.g. a world environment and its camera controls. */
  children?: ReactNode;
  interactive?: boolean;
  /** Clip the render to a circle inscribed in the view, for round avatars. */
  mask?: 'circle';
  /** Height of the surface she stands on. World rooms with a raised stage set this. */
  standY?: number;
  /** Drives her along the runway while a show runs. World view only. */
  performer?: ShowSampler;
  /** What she wears in this view. Defaults to the closet's current outfit; compare mode passes its own. */
  outfit?: Outfit;
}

/**
 * A DOM box that shows Muse. Mount as many as you like: they all share the
 * canvas above, the cached geometry and the same engine state.
 */
export function MuseView({ framing, className, children, interactive = true, mask, standY = 0, performer, outfit }: MuseViewProps) {
  const register = useViewRegistry((s) => s.register);
  const look = useMusePreferences((s) => s.look);
  const currentOutfit = useCloset((s) => s.current);
  const worn = outfit ?? currentOutfit;
  const reducedMotion = usePrefersReducedMotion();
  useEffect(() => register(framing === 'world' ? 'hero' : 'mini'), [register, framing]);
  const onSelect = interactive ? () => activityBus.emit({ type: 'avatar.interacted', target: 'avatar' }) : undefined;

  return (
    <View className={className} style={{ width: '100%', height: '100%' }}>
      <FramedCamera framing={framing} />
      {/* World rooms bring their own lights; thumbnails share the simple studio rig. */}
      {framing !== 'world' && <StudioLights />}
      <MuseVrm look={look} outfit={worn} reducedMotion={reducedMotion} sparkles={quality.sparkles} onSelect={onSelect} standY={standY} castShadow={framing === 'world' && quality.shadows === 'soft'} reflectable={framing === 'world' && quality.reflections !== 'none'} groundShadow={quality.shadows !== 'soft' || framing !== 'world'} performer={performer} />
      {children}
      {mask === 'circle' && <CircleMask />}
    </View>
  );
}

export { quality };
