import { forwardRef, useImperativeHandle, useRef } from 'react';
import type * as THREE from 'three';
import type { Expression } from '../poses';
import { capsule, sphere } from './geometry';
import type { MuseMaterials } from './materials';

export interface FaceHandle {
  apply(expression: Expression, blink: number, k: number): void;
}

interface Props {
  m: MuseMaterials;
  segments: number;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Big glossy eyes, winged liner, plum lips, a beauty mark. Driven by refs, never by React state. */
export const Face = forwardRef<FaceHandle, Props>(function Face({ m, segments }, ref) {
  const eyes = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const irises = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const brows = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)];
  const corners = [useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null)];
  const mouth = useRef<THREE.Mesh>(null);
  const lowerLip = useRef<THREE.Mesh>(null);
  const blushes = useRef<THREE.Group>(null);
  const s = segments;

  useImperativeHandle(ref, () => ({
    apply(e, blink, k) {
      eyes.forEach((eye) => {
        if (eye.current) eye.current.scale.y = Math.max(0.08, 1 - blink);
      });
      irises.forEach((iris) => {
        if (!iris.current) return;
        iris.current.position.x = lerp(iris.current.position.x, e.gazeX * 0.004, k);
        iris.current.position.y = lerp(iris.current.position.y, e.gazeY * 0.004, k);
      });
      brows.forEach((brow, i) => {
        if (!brow.current) return;
        brow.current.position.y = lerp(brow.current.position.y, 0.137 + e.browUp * 0.006, k);
        brow.current.rotation.z = lerp(brow.current.rotation.z, Math.PI / 2 + (i === 0 ? 1 : -1) * (0.1 + e.browUp * 0.1), k);
      });
      corners.forEach((c) => {
        if (c.current) c.current.position.y = lerp(c.current.position.y, 0.054 + e.smile * 0.007, k);
      });
      if (mouth.current) mouth.current.scale.y = lerp(mouth.current.scale.y, 0.001 + e.mouthOpen * 0.011, k);
      if (lowerLip.current) lowerLip.current.position.y = lerp(lowerLip.current.position.y, 0.048 - e.mouthOpen * 0.008, k);
      if (blushes.current) blushes.current.scale.setScalar(lerp(blushes.current.scale.x, 0.8 + e.smile * 0.3, k));
    },
  }));

  return (
    <group>
      {[-1, 1].map((side, i) => (
        <group key={side} position={[side * 0.039, 0.104, 0.093]}>
          <group ref={eyes[i]}>
            <mesh geometry={sphere(s)} material={m.eyeWhite} scale={[0.027, 0.02, 0.011]} rotation={[0, 0, side * -0.1]} />
            <group ref={irises[i]}>
              <mesh geometry={sphere(s)} material={m.iris} scale={[0.0145, 0.0155, 0.006]} position={[0, -0.001, 0.0075]} />
              <mesh geometry={sphere(12)} material={m.ink} scale={[0.0065, 0.007, 0.003]} position={[0, -0.001, 0.0118]} />
              <mesh geometry={sphere(8)} material={m.glow} scale={0.0028} position={[side * -0.004, 0.004, 0.0135]} />
            </group>
          </group>
          {/* upper lash line with a winged flick */}
          <mesh geometry={capsule(0.0024, 0.046, 8)} material={m.ink} position={[0, 0.0195, 0.008]} rotation={[0, 0, Math.PI / 2 + side * -0.12]} />
          <mesh geometry={capsule(0.0017, 0.012, 8)} material={m.ink} position={[side * 0.031, 0.023, 0.004]} rotation={[0, 0, side * -1.0]} />
        </group>
      ))}
      {[-1, 1].map((side, i) => (
        <mesh key={`b${side}`} ref={brows[i]} geometry={capsule(0.0022, 0.03, 8)} material={m.ink} position={[side * 0.041, 0.137, 0.095]} rotation={[0, 0, Math.PI / 2]} />
      ))}
      <mesh geometry={sphere(s)} material={m.skin} scale={[0.009, 0.014, 0.012]} position={[0, 0.08, 0.1]} />
      <mesh geometry={capsule(0.0075, 0.02, s)} material={m.lips} position={[0, 0.057, 0.093]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, 0.8]} />
      <mesh ref={lowerLip} geometry={capsule(0.009, 0.016, s)} material={m.lips} position={[0, 0.048, 0.092]} rotation={[0, 0, Math.PI / 2]} scale={[1, 1, 0.8]} />
      <mesh ref={mouth} geometry={sphere(12)} material={m.ink} scale={[0.012, 0.001, 0.004]} position={[0, 0.0525, 0.095]} />
      {[-1, 1].map((side, i) => (
        <mesh key={`c${side}`} ref={corners[i]} geometry={sphere(10)} material={m.lips} scale={0.0045} position={[side * 0.0175, 0.054, 0.093]} />
      ))}
      <group ref={blushes}>
        {[-1, 1].map((side) => (
          <mesh key={side} geometry={sphere(12)} material={m.blush} scale={[0.017, 0.011, 0.004]} position={[side * 0.056, 0.076, 0.092]} />
        ))}
      </group>
      <mesh geometry={sphere(8)} material={m.ink} scale={0.0022} position={[0.03, 0.045, 0.094]} />
    </group>
  );
});
