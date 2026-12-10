import { Environment, Lightformer } from '@react-three/drei';
import { BackSide } from 'three';
import { quality } from '../../three/Stage';
import type { Palette } from '../palettes';

/** Soft pastel key, fill and rim, plus a bright image-based reflection of a studio. */
export function SceneLights({ palette }: { palette: Palette }) {
  const l = palette.light;
  return (
    <>
      <hemisphereLight args={[l.hemiSky, l.hemiGround, quality.environmentLighting ? 0.75 : 1.5]} />
      <directionalLight position={[2.5, 4.5, 4]} intensity={1.35} color={l.key} />
      <directionalLight position={[-3.5, 2.5, 2]} intensity={0.9} color={l.fill} />
      <directionalLight position={[0.5, 3, -3.5]} intensity={1.2} color={l.rim} />
      {quality.environmentLighting && (
        <Environment resolution={64} frames={1} environmentIntensity={0.55}>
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
    </>
  );
}
