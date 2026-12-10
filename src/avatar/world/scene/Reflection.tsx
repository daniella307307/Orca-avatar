import { useFrame } from '@react-three/fiber';
import { MeshReflectorMaterial as ReflectorImpl } from '@react-three/drei/materials/MeshReflectorMaterial.js';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { reflectionLod } from '../../three/reflectionLod';
import { useDisposable } from '../../three/useDisposable';

/*
 * Planar reflections that stay cheap. A reflection re-renders the scene from
 * behind the mirror, so its cost is a whole extra scene per mirror. Two
 * levers keep that affordable:
 *   - <ReflectCull> groups (furniture, props, bunting) are hidden during the
 *     reflection pass, so a mirror shows her, the runway and the backdrop
 *     rather than every shoe on the shelf;
 *   - the pass runs every `every` frames and the last image is reused.
 * Shading is drei's own MeshReflectorMaterial, driven by our render loop.
 */
const culled = new Set<THREE.Object3D>();

/** Children are left out of reflection passes. They still render normally. */
export function ReflectCull({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useEffect(() => {
    const g = group.current;
    if (!g) return;
    culled.add(g);
    return () => void culled.delete(g);
  }, []);
  return <group ref={group}>{children}</group>;
}

const reflectorPlane = new THREE.Plane();
const normal = new THREE.Vector3();
const reflectorPos = new THREE.Vector3();
const cameraPos = new THREE.Vector3();
const view = new THREE.Vector3();
const target = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const rotation = new THREE.Matrix4();
const clipPlane = new THREE.Vector4();
const q = new THREE.Vector4();
const frustum = new THREE.Frustum();
const projView = new THREE.Matrix4();
const prevClear = new THREE.Color();

export interface ReflectiveMeshProps extends Omit<React.ComponentProps<'mesh'>, 'material'> {
  geometry: THREE.BufferGeometry;
  /** Square render-target size in pixels. */
  resolution: number;
  /** Render the reflection every n-th frame. */
  every?: number;
  /** 0..1: how much of the surface colour is replaced by the reflection. */
  mirror: number;
  mixStrength: number;
  color: string;
  roughness?: number;
  /** What shows where nothing reflects. Pastel, because the surface multiplies by it. */
  clear?: string;
}

/** A mesh whose material shows a live, throttled planar reflection of the scene. */
export function ReflectiveMesh({ geometry, resolution, every = 2, mirror, mixStrength, color, roughness = 0.4, clear = '#fff1f6', ...meshProps }: ReflectiveMeshProps) {
  const mesh = useRef<THREE.Mesh>(null);
  const frame = useRef(0);
  const textureMatrix = useMemo(() => new THREE.Matrix4(), []);
  const virtualCamera = useMemo(() => new THREE.PerspectiveCamera(), []);
  const fbo = useDisposable(() => {
    const t = new THREE.WebGLRenderTarget(resolution, resolution, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType });
    t.depthBuffer = true;
    return t;
  }, [resolution]);
  const material = useDisposable(() => {
    const m = new ReflectorImpl({ color, roughness, metalness: 0 });
    m.tDiffuse = fbo.texture;
    m.textureMatrix = textureMatrix;
    m.mirror = mirror;
    m.mixStrength = mixStrength;
    return m;
  }, [fbo, textureMatrix, color, roughness, mirror, mixStrength]);

  useFrame(({ gl, scene, camera }) => {
    const m = mesh.current;
    if (!m || frame.current++ % every !== 0) return;
    m.updateWorldMatrix(true, false);
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!frustum.setFromProjectionMatrix(projView).intersectsObject(m)) return;

    reflectorPos.setFromMatrixPosition(m.matrixWorld);
    cameraPos.setFromMatrixPosition(camera.matrixWorld);
    rotation.extractRotation(m.matrixWorld);
    normal.set(0, 0, 1).applyMatrix4(rotation);
    view.subVectors(reflectorPos, cameraPos);
    if (view.dot(normal) > 0) return; // facing away

    view.reflect(normal).negate().add(reflectorPos);
    rotation.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rotation).add(cameraPos);
    target.subVectors(reflectorPos, lookAt).reflect(normal).negate().add(reflectorPos);
    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.far = camera.far;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy((camera as THREE.PerspectiveCamera).projectionMatrix);

    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    textureMatrix.multiply(virtualCamera.projectionMatrix).multiply(virtualCamera.matrixWorldInverse).multiply(m.matrixWorld);

    // Oblique near plane: clip everything behind the mirror (Lengyel).
    reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorPos).applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(reflectorPlane.normal.x, reflectorPlane.normal.y, reflectorPlane.normal.z, reflectorPlane.constant);
    const p = virtualCamera.projectionMatrix.elements;
    q.x = (Math.sign(clipPlane.x) + (p[8] ?? 0)) / (p[0] ?? 1);
    q.y = (Math.sign(clipPlane.y) + (p[9] ?? 0)) / (p[5] ?? 1);
    q.z = -1;
    q.w = (1 + (p[10] ?? 0)) / (p[14] ?? 1);
    clipPlane.multiplyScalar(2 / clipPlane.dot(q));
    p[2] = clipPlane.x;
    p[6] = clipPlane.y;
    p[10] = clipPlane.z + 1;
    p[14] = clipPlane.w;

    const hidden = [m, ...culled].filter((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    const shadowAuto = gl.shadowMap.autoUpdate;
    const xr = gl.xr.enabled;
    const clearAlpha = gl.getClearAlpha();
    gl.getClearColor(prevClear);
    const background = scene.background;
    // Matrices were refreshed by last frame's main render; walking ~700 nodes again per pass is pure overhead.
    const autoUpdate = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    scene.background = null;
    gl.xr.enabled = false;
    gl.shadowMap.autoUpdate = false;
    gl.setClearColor(clear, 1);
    gl.setRenderTarget(fbo);
    gl.clear();
    reflectionLod.enter();
    gl.render(scene, virtualCamera);
    reflectionLod.exit();
    gl.setRenderTarget(null);
    gl.setClearColor(prevClear, clearAlpha);
    scene.background = background;
    scene.matrixWorldAutoUpdate = autoUpdate;
    gl.xr.enabled = xr;
    gl.shadowMap.autoUpdate = shadowAuto;
    hidden.forEach((o) => (o.visible = true));
  });

  return <mesh ref={mesh} geometry={geometry} material={material} {...meshProps} />;
}
