import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { BackSide } from 'three';
import { quality } from '../../three/Stage';
import type { Palette } from '../palettes';

/** Where the key light stands. The rig draws a fixture here so the shadow has a visible source. */
export const KEY_LIGHT: readonly [number, number, number] = [-1.7, 3.7, 3.6];

/**
 * Re-renders the shadow map every other frame. The key light and her move
 * slowly relative to 60 Hz, and the map is a large share of the CPU cost.
 */
function ShadowThrottle() {
  const gl = useThree((s) => s.gl);
  const frame = useRef(0);
  useFrame(() => {
    gl.shadowMap.autoUpdate = frame.current++ % 2 === 0;
  });
  useEffect(() => () => void (gl.shadowMap.autoUpdate = true), [gl]);
  return null;
}

/**
 * Soft pastel key, fill and rim, plus a bright image-based reflection of a
 * studio. High tier: the key is a shadow-casting spotlight (PCF soft).
 */
export function SceneLights({ palette, standY }: { palette: Palette; standY: number }) {
  const l = palette.light;
  const soft = quality.shadows === 'soft';
  return (
    <>
      <hemisphereLight args={[l.hemiSky, l.hemiGround, quality.environmentLighting ? 0.5 : 2.2]} />
      <directionalLight position={[2.5, 4.5, 4]} intensity={0.55} color={l.key} />
      <directionalLight position={[0.5, 3, -3.5]} intensity={0.9} color={l.rim} />
      {quality.environmentLighting && (
        <spotLight
          position={[...KEY_LIGHT]}
          angle={0.5}
          penumbra={0.9}
          intensity={soft ? 190 : 120}
          decay={2}
          distance={14}
          color={l.spot}
          castShadow={soft}
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
          shadow-camera-near={1}
          shadow-camera-far={12}
        />
      )}
      {quality.environmentLighting && <spotLight position={[2.4, 3.6, 2.8]} angle={0.6} penumbra={1} intensity={30} decay={2} distance={12} color={l.fill} />}
      {/* Low tier has no spotlight or environment map, which is what lights the toon (MToon) materials on high. A strong directional key from the same side stands in for them, with a gentle fill. */}
      {!quality.environmentLighting && <directionalLight position={[...KEY_LIGHT]} intensity={2.4} color={l.spot} />}
      {!quality.environmentLighting && <directionalLight position={[-3.5, 2.5, 2]} intensity={1.3} color={l.fill} />}
      {quality.environmentLighting && (
        <Environment resolution={64} frames={1} environmentIntensity={0.4}>
          {/* A bright pastel dome, so metals and glass reflect cream and pink instead of black. */}
          <mesh scale={50}>
            <sphereGeometry args={[1, 16, 12]} />
            <meshBasicMaterial color={l.hemiSky} side={BackSide} toneMapped={false} />
          </mesh>
          <Lightformer form="rect" intensity={2.2} color="#fff1f7" position={[0, 3.5, 2]} scale={[5, 2, 1]} />
          <Lightformer form="ring" intensity={2} color={l.rim} position={[-3, 1.5, -2]} scale={2} />
          <Lightformer form="rect" intensity={1.4} color={l.fill} position={[3.5, 1, 1]} scale={[2, 4, 1]} />
        </Environment>
      )}
      {soft && <ShadowThrottle />}
      {/* Baked once: it grounds furniture and props. She keeps her own moving blob. */}
      {quality.shadows === 'contact' && (
        <ContactShadows position={[0, standY + 0.004, 0]} scale={[9, 11]} far={1.6} blur={2.6} opacity={0.5} resolution={512} color="#9a6f9f" frames={1} />
      )}
    </>
  );
}
