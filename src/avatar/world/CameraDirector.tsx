import { CameraControls, type CameraControlsImpl } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { CAMERA_LIMITS, CAMERA_PRESETS, fovForAspect, useCameraDirector } from './camera';

/** Where she is on the floor, for the follow camera. Null when she is not being moved. */
export type FigureAnchor = () => { x: number; z: number } | null;

const DEG = Math.PI / 180;

/**
 * Orbit, zoom and preset cuts for the world view. Presets glide (instant cuts
 * under reduced motion). The follow preset keeps whatever orbit offset you
 * dragged to and slides the camera along with her.
 */
export function CameraDirector({ reducedMotion, anchor }: { reducedMotion: boolean; anchor?: FigureAnchor }) {
  const controls = useRef<CameraControlsImpl>(null);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const preset = useCameraDirector((s) => s.preset);
  const fov = useRef(CAMERA_PRESETS[preset].fov);
  const lastCommand = useRef(useCameraDirector.getState().command?.id ?? 0);
  // drei rebuilds the controls when the default camera is swapped in, so remember which instance has been placed.
  const placed = useRef<CameraControlsImpl | null>(null);
  // The controls listen on the stage, not the whole page, so dragging a panel never spins the room.
  const domElement = useMemo(() => document.querySelector<HTMLElement>('[data-muse-stage]') ?? undefined, []);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const { ACTION } = (c.constructor as typeof CameraControlsImpl);
    c.mouseButtons.right = ACTION.NONE;
    c.mouseButtons.middle = ACTION.NONE;
    c.touches.two = ACTION.TOUCH_DOLLY;
    c.touches.three = ACTION.NONE;
  }, []);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const p = CAMERA_PRESETS[preset];
    const at = p.follow ? (anchor?.() ?? { x: 0, z: 0 }) : { x: 0, z: 0 };
    const animate = placed.current === c && !reducedMotion;
    placed.current = c;
    void c.setLookAt(p.position[0] + at.x, p.position[1], p.position[2] + at.z, p.target[0] + at.x, p.target[1], p.target[2] + at.z, animate);
    if (!animate) fov.current = p.fov;
  }, [preset, reducedMotion, anchor, camera]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    const p = CAMERA_PRESETS[preset];

    const command = useCameraDirector.getState().command;
    if (command && command.id !== lastCommand.current) {
      lastCommand.current = command.id;
      if (command.kind === 'zoom') void c.dolly(command.amount, !reducedMotion);
      else void c.rotate(command.amount * DEG, 0, !reducedMotion);
    }

    if (p.follow) {
      const at = anchor?.();
      if (at) void c.moveTo(at.x, p.target[1], at.z, !reducedMotion);
    }

    fov.current += (p.fov - fov.current) * (reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 6));
    const next = fovForAspect(fov.current, aspect);
    if (Math.abs(camera.fov - next) > 0.01) {
      camera.fov = next;
      camera.updateProjectionMatrix();
    }
  });

  return (
    <CameraControls
      ref={controls}
      domElement={domElement}
      minDistance={CAMERA_LIMITS.minDistance}
      maxDistance={CAMERA_LIMITS.maxDistance}
      minPolarAngle={CAMERA_LIMITS.minPolar}
      maxPolarAngle={CAMERA_LIMITS.maxPolar}
      smoothTime={reducedMotion ? 0.001 : 0.35}
      draggingSmoothTime={reducedMotion ? 0.001 : 0.12}
    />
  );
}
