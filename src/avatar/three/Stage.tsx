import { Environment, Lightformer, OrbitControls, PerspectiveCamera, View } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import { MeshBasicMaterial, NoBlending, PerspectiveCamera as PerspectiveCameraImpl, Vector3 } from 'three';
import { activityBus } from '../../activity/bus';
import { useMusePreferences } from '../customization/preferences';
import { detectQuality, usePageVisible, usePrefersReducedMotion, type QualitySettings } from './capabilities';
import { MuseFigure } from './figure/MuseFigure';
import { useDisposable } from './useDisposable';
import { useViewRegistry } from './viewRegistry';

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
      frameloop={frameloop}
      eventSource={eventSource}
      eventPrefix="client"
      gl={{ antialias: quality.tier !== 'low', alpha: true, powerPreference: 'high-performance' }}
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
  world: { position: [0.6, 1.35, 4.2], target: [0, 0.95, 0], fov: 38 },
};

function FramedCamera({ framing }: { framing: Framing }) {
  const camera = useRef<THREE.PerspectiveCamera>(null);
  const { position, target, fov } = CAMERAS[framing];
  useLayoutEffect(() => camera.current?.lookAt(...target), [target]);
  return <PerspectiveCamera ref={camera} makeDefault position={position} fov={fov} near={0.05} far={60} />;
}

function StudioLights({ environment }: { environment: boolean }) {
  return (
    <>
      <hemisphereLight args={['#f6dcff', '#2a0f2a', 0.7]} />
      <directionalLight position={[2.5, 4, 3]} intensity={2.1} color="#ffe6d6" />
      <directionalLight position={[-3, 2.5, -2.5]} intensity={2.6} color="#b06cff" />
      <pointLight position={[0, 1.6, 1.4]} intensity={0.6} color="#ffd1e8" distance={4} />
      {environment && (
        <Environment resolution={64} frames={1}>
          <Lightformer form="rect" intensity={2} color="#ffe3f0" position={[0, 3, 2]} scale={[4, 2, 1]} />
          <Lightformer form="ring" intensity={3} color="#a254ff" position={[-3, 1, -2]} scale={2} />
          <Lightformer form="rect" intensity={1} color="#6d1a30" position={[3, 0, 0]} scale={[2, 4, 1]} />
        </Environment>
      )}
    </>
  );
}

function WorldControls({ reducedMotion }: { reducedMotion: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  return (
    <OrbitControls
      onChange={() => invalidate()}
      target={CAMERAS.world.target}
      enablePan={false}
      minDistance={1.6}
      maxDistance={6}
      minPolarAngle={0.6}
      maxPolarAngle={1.6}
      enableDamping={!reducedMotion}
    />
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
  /** Extra scene content, e.g. a world environment. */
  children?: ReactNode;
  interactive?: boolean;
  /** Clip the render to a circle inscribed in the view, for round avatars. */
  mask?: 'circle';
}

/**
 * A DOM box that shows Muse. Mount as many as you like: they all share the
 * canvas above, the cached geometry and the same engine state.
 */
export function MuseView({ framing, className, children, interactive = true, mask }: MuseViewProps) {
  const register = useViewRegistry((s) => s.register);
  const look = useMusePreferences((s) => s.look);
  const reducedMotion = usePrefersReducedMotion();
  useEffect(() => register(framing === 'world' ? 'hero' : 'mini'), [register, framing]);
  const onSelect = interactive ? () => activityBus.emit({ type: 'avatar.interacted', target: 'avatar' }) : undefined;

  return (
    <View className={className} style={{ width: '100%', height: '100%' }}>
      <FramedCamera framing={framing} />
      <StudioLights environment={framing === 'world' && quality.environmentLighting} />
      {framing === 'world' && <WorldControls reducedMotion={reducedMotion} />}
      <MuseFigure look={look} segments={quality.segments} reducedMotion={reducedMotion} sparkles={quality.sparkles} onSelect={onSelect} />
      {children}
      {mask === 'circle' && <CircleMask />}
    </View>
  );
}

export { quality };
