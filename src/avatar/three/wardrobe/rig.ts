import type { MToonMaterial, VRM } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { generateGarment } from '../../../wardrobe/generate/generate';
import { tuckOf, type GarmentRecipe } from '../../../wardrobe/generate/recipe';
import type { GarmentMesh } from '../../../wardrobe/generate/mesh';
import type { BodyRegion, ItemId, Outfit } from '../../../wardrobe/types';
import { materialsOf, bodyFromVrm, type LoadedBody } from './bodyFromVrm';
import { BodyMask } from './bodyMask';
import { buildGarmentObject, type GarmentObject } from './garmentObject';
import { LAYER_RANK, planLayers } from '../../../wardrobe/generate/layers';
import { indexSkin, type SkinIndex } from '../../../wardrobe/generate/tight';
import { buildRigidObject, type RigidObject } from './rigidObject';
import { FaceMakeup, paintLayersOf } from './makeup';
import { cleanSkinTexture, restoreSkinTexture } from './skinClean';
import { hiddenRegions, resolveWorn, type Worn } from './worn';

function layerDepth(group: THREE.Group, rank: number): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      // Only the constant offset: a slope term would also tear a single garment where it meets itself edge-on.
      m.polygonOffset = rank > 0;
      m.polygonOffsetFactor = 0;
      m.polygonOffsetUnits = -rank;
    }
  });
}

type BuiltinPart = 'onepiece' | 'shoes' | 'hair';
const PART_OF_MATERIAL: [BuiltinPart, RegExp][] = [
  ['onepiece', /Onepice.*_CLOTH/],
  ['shoes', /Shoes.*_CLOTH/],
  ['hair', /_HAIR/],
];

/** Colours the built-in parts take from the worn variants. */
export interface BuiltinColors {
  readonly outfit?: string;
  readonly shoes?: string;
}

/** Anything the rig can put on and take off again: fitted garments and mounted rigid items alike. */
type Mountable = RigidObject;

/**
 * Puts an outfit on one VRM instance: toggles the stand-in's own cloth parts,
 * builds and mounts generated garments (cached per item and variant), hides
 * body skin under them. Owns everything it adds and removes it on dispose.
 */
export class WardrobeRig {
  readonly loaded: LoadedBody | null;
  private readonly builtin = new Map<BuiltinPart, THREE.Mesh[]>();
  private readonly template: MToonMaterial | undefined;
  private readonly mask: BodyMask | null;
  private readonly makeup: FaceMakeup;
  private readonly skinTextures: THREE.CanvasTexture[];
  private readonly garments = new Map<string, Mountable | null>();
  private readonly covers = new Map<string, readonly GarmentMesh[]>();
  /** Per garment: its meshes and the body regions each one covers, so the base layer can give way to what is worn over it. */
  private readonly pieces = new Map<string, { group: THREE.Group; regions: readonly (readonly BodyRegion[])[] }>();
  private mounted = new Set<string>();
  /** Fitted garments by key with the layer they are worn in, so inner ones can be pressed flat under outerwear. */
  private readonly fitted = new Map<string, { obj: GarmentObject; slot: string; tucked: boolean }>();
  private skin: SkinIndex | null = null;
  /** Ids the last `apply` drew, for tests and the dev overlay. */
  rendered: ItemId[] = [];

  constructor(private readonly vrm: VRM) {
    this.loaded = bodyFromVrm(vrm);
    this.mask = this.loaded ? new BodyMask(this.loaded) : null;
    this.makeup = new FaceMakeup(vrm);
    this.skinTextures = cleanSkinTexture(vrm);
    vrm.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = materialsOf(mesh)[0]?.name ?? '';
      for (const [part, pattern] of PART_OF_MATERIAL) {
        if (!pattern.test(name)) continue;
        const list = this.builtin.get(part) ?? [];
        list.push(mesh);
        this.builtin.set(part, list);
      }
    });
    const dress = this.builtin.get('onepiece')?.[0];
    const surface = dress ? materialsOf(dress)[0] : undefined;
    this.template = surface && (surface as MToonMaterial).isMToonMaterial ? (surface as MToonMaterial) : undefined;
  }

  apply(outfit: Outfit): { worn: Worn[]; colors: BuiltinColors } {
    const worn = resolveWorn(outfit);
    const builtinOn = new Set<BuiltinPart>();
    let colors: BuiltinColors = {};
    for (const w of worn) {
      if (w.item.asset.kind !== 'builtin') continue;
      builtinOn.add(w.item.asset.part);
      if (w.item.asset.part === 'onepiece') colors = { ...colors, outfit: w.variant.colors[0] };
      if (w.item.asset.part === 'shoes') colors = { ...colors, shoes: w.variant.colors[0] };
    }
    for (const [part, meshes] of this.builtin) for (const m of meshes) m.visible = builtinOn.has(part);

    const wanted = new Set<string>();
    for (const w of worn) {
      if (w.item.asset.kind !== 'generated') continue;
      const key = `${w.item.id}:${w.variant.id}`;
      wanted.add(key);
      if (!this.garments.has(key)) this.garments.set(key, this.build(w, w.item.asset.recipe));
    }
    for (const key of this.mounted) if (!wanted.has(key)) this.garments.get(key)?.detach();
    for (const key of wanted) this.garments.get(key)?.attach();
    this.mounted = wanted;
    this.evict(wanted);

    this.layer(worn);
    this.yieldBase(worn);
    const cover = [...wanted].sort().flatMap((k) => this.covers.get(k) ?? []);
    this.mask?.set(hiddenRegions(worn), { key: [...wanted].sort().join(','), meshes: cover });
    this.makeup.apply(paintLayersOf(worn));
    this.rendered = worn.map((w) => w.item.id);
    return { worn, colors };
  }

  /** Layering: with outerwear on, everything worn under it is pressed down onto the body so the outer layer never has to clear drape or looseness. */
  private layer(worn: readonly Worn[]): void {
    const skin = (): SkinIndex => (this.skin ??= indexSkin(this.loaded!.model.body));
    const on = worn.flatMap((w) => {
      const f = this.fitted.get(`${w.item.id}:${w.variant.id}`);
      return f && w.item.slot in LAYER_RANK ? [f] : [];
    });
    const plans = planLayers(on.map((f) => ({ slot: f.slot, tucked: f.tucked, hemY: f.obj.hemY(), topY: f.obj.topY(), ring: () => f.obj.hemRing() })));
    on.forEach((f, i) => {
      layerDepth(f.obj.group, plans[i]!.rank);
      f.obj.press(plans[i]!, skin);
    });
  }

  /** Base-layer pieces whose body regions another worn item already hides are not drawn: no white shorts showing below a swimsuit or gown. */
  private yieldBase(worn: readonly Worn[]): void {
    const covered = new Set<BodyRegion>();
    for (const w of worn) if (w.item.slot !== 'base') for (const r of w.item.hides) covered.add(r);
    for (const w of worn) {
      const piece = w.item.slot === 'base' ? this.pieces.get(`${w.item.id}:${w.variant.id}`) : undefined;
      if (!piece) continue;
      piece.group.children.forEach((mesh, i) => {
        const core = (piece.regions[i] ?? []).filter((r) => r === 'chest' || r === 'belly' || r === 'hips' || r === 'thighs');
        mesh.visible = !(core.length > 0 && core.every((r) => covered.has(r)));
      });
    }
  }

  private build(w: Worn, recipe: GarmentRecipe): Mountable | null {
    const t0 = performance.now();
    let built: Mountable | null = null;
    if (recipe.shape === 'rigid') built = buildRigidObject(this.vrm, recipe, w.variant.colors, this.template);
    else if (this.loaded) {
      const loaded = this.loaded;
      const parts = generateGarment(loaded.model, recipe);
      this.covers.set(`${w.item.id}:${w.variant.id}`, parts.map((p) => p.mesh));
      const key = `${w.item.id}:${w.variant.id}`;
      const obj = parts.length ? buildGarmentObject(loaded, parts, w.variant.colors, this.template) : null;
      if (obj) {
        this.fitted.set(key, { obj, slot: w.item.slot, tucked: tuckOf(recipe) === 'in' });
      }
      if (obj && recipe.shape === 'composite' && recipe.parts.length === obj.group.children.length) this.pieces.set(key, { group: obj.group, regions: recipe.parts.map((p) => (p.shape === 'shell' ? p.regions : [])) });
      built = obj && { attach: () => loaded.parent.add(obj.group), detach: () => obj.group.removeFromParent(), dispose: () => obj.dispose() };
    }
    if (import.meta.env.DEV) {
      const stats = ((window as unknown as { __orcaWardrobeGen?: Record<string, number> }).__orcaWardrobeGen ??= {});
      stats[w.item.id] = performance.now() - t0;
    }
    return built;
  }

  /** Keeps at most a dozen unworn garments around for quick re-wearing. */
  private evict(wanted: ReadonlySet<string>): void {
    const stale = [...this.garments.keys()].filter((k) => !wanted.has(k));
    for (const key of stale.slice(0, Math.max(0, stale.length - 12))) {
      this.garments.get(key)?.dispose();
      this.garments.delete(key);
      this.covers.delete(key);
      this.pieces.delete(key);
      this.fitted.delete(key);
    }
  }

  /** Repaints makeup against the skin tint currently on the face material. */
  refreshMakeup(): void {
    this.makeup.refresh();
  }

  dispose(): void {
    this.mask?.dispose();
    this.makeup.dispose();
    restoreSkinTexture(this.vrm);
    for (const t of this.skinTextures) t.dispose();
    for (const g of this.garments.values()) {
      g?.detach();
      g?.dispose();
    }
    this.garments.clear();
  }
}

/**
 * Lets tests and tools see what is on screen without reading pixels: the
 * document element carries one comma-separated id list per live rig.
 */
const live = new Map<object, readonly string[]>();
export function publishRendered(owner: object, ids: readonly string[] | null): void {
  if (ids) live.set(owner, ids);
  else live.delete(owner);
  document.documentElement.dataset.wardrobeItems = [...live.values()].map((l) => l.join(',')).join('|');
}
