import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const downloads = new Map<string, Promise<ArrayBuffer>>();

/** Downloads a model once; failed downloads are forgotten so a later mount can retry. */
function download(url: string): Promise<ArrayBuffer> {
  let pending = downloads.get(url);
  if (!pending) {
    pending = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return res.arrayBuffer();
    });
    pending.catch(() => downloads.delete(url));
    downloads.set(url, pending);
  }
  return pending;
}

/**
 * A fresh VRM instance. Each view needs its own scene graph (an Object3D has
 * one parent), but they all share the single download.
 */
export async function loadVrm(url: string): Promise<VRM> {
  const data = await download(url);
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(data, '');
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error(`${url} is not a VRM model`);
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  // Skinned bounds come from the bind pose and would clip animated limbs.
  vrm.scene.traverse((o) => (o.frustumCulled = false));
  return vrm;
}

export const disposeVrm = (vrm: VRM) => VRMUtils.deepDispose(vrm.scene);
