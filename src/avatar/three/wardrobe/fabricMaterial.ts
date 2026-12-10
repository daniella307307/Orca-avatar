import { MToonMaterial } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { fabricPalette, PATTERN_INFO } from '../../../wardrobe/generate/fabric';
import type { Fabric } from '../../../wardrobe/generate/recipe';

/**
 * Garment cloth: the avatar's own MToon toon shading (cloned from her dress so
 * outline width, outline colour and the toon pipeline match), with the texture
 * replaced by a pattern computed in the fragment shader. Pattern coordinates are
 * per-vertex metres wrapped around the limb or torso the cloth rides on (see
 * `attachPatternUv`), so repeats have real-world size, close round the body with
 * no seam and no projection blend, and are glued to the cloth in motion.
 */

const PATTERN_GLSL = /* glsl */ `
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform float uPattern;
uniform float uScale;
varying vec2 vPatUv;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}

// 1 inside a band of half-width w centred on c (all in repeat units), antialiased by aa.
float band(float x, float c, float w, float aa) {
  float d = abs(fract(x - c + 0.5) - 0.5);
  return 1.0 - smoothstep(w - aa, w + aa, d);
}

// The pattern at uv (metres). aa is the pixel footprint in repeat units; patterns too fine to resolve melt into their mean colour.
vec3 patternAt(vec2 uv, float footprint, vec3 c1, vec3 c2, vec3 c3) {
  float s = uScale;
  vec2 q = uv / s;
  float aa = clamp(footprint / s, 0.0005, 2.0);
  float melt = smoothstep(0.18, 0.5, aa);
  if (uPattern < 1.5) { // stripes
    float k = band(q.y, 0.25, 0.25, aa);
    return mix(mix(c1, c2, k), mix(c1, c2, 0.5), melt);
  }
  if (uPattern < 2.5) { // gingham: pale cells, a mid weave and a dark crossing
    float a = band(q.x, 0.25, 0.25, aa);
    float b = band(q.y, 0.25, 0.25, aa);
    float k = (a + b) * 0.5;
    return mix(mix(c1, c2, k), mix(c1, c2, 0.5), melt);
  }
  if (uPattern < 3.5) { // plaid: a tartan sett of four units
    vec2 p = q / 4.0;
    float aw = aa / 4.0;
    float wx = band(p.x, 0.25, 0.13, aw), wy = band(p.y, 0.25, 0.13, aw);
    float tx = band(p.x, 0.75, 0.022, aw), ty = band(p.y, 0.75, 0.022, aw);
    vec3 dark = c2 * 0.62;
    vec3 c = mix(c1, c2, max(wx, wy) * 0.8);
    c = mix(c, dark, wx * wy * 0.75);
    c = mix(c, c3, max(tx, ty) * 0.95);
    float twill = 0.5 + 0.5 * sin((q.x + q.y) * 6.2831853 * 1.5);
    c *= 1.0 - 0.06 * twill * (1.0 - melt);
    return mix(c, mix(mix(c1, c2, 0.45), c3, 0.12), melt);
  }
  if (uPattern < 4.5) { // polka
    vec2 g = q;
    float row = floor(g.y);
    g.x += mod(row, 2.0) * 0.5;
    vec2 cell = fract(g) - 0.5;
    float d = length(cell);
    float k = 1.0 - smoothstep(0.2 - aa, 0.2 + aa, d);
    return mix(mix(c1, c2, k), mix(c1, c2, 0.13), melt);
  }
  if (uPattern < 5.5) { // denim: a fine diagonal twill, warp streaks and a soft fade, never a blotch
    float tw = 0.5 + 0.5 * sin((q.x + q.y) * 6.2831853);
    float weft = 0.5 + 0.5 * sin(q.y * 6.2831853 * 0.5);
    float streak = vnoise(vec2(uv.x / 0.004, uv.y / 0.03));
    float fade = vnoise(uv / 0.14);
    float detail = (0.55 * tw + 0.25 * weft) * (1.0 - melt);
    float k = 0.22 * detail + 0.07 * streak + 0.1 * smoothstep(0.35, 0.8, fade);
    return mix(c1, c2, k);
  }
  if (uPattern < 6.5) { // knit: vertical ribs with little v-stitches
    float rib = 0.5 + 0.5 * cos(q.x * 6.2831853);
    float v = 0.5 + 0.5 * cos((q.y + abs(fract(q.x) - 0.5)) * 6.2831853);
    float k = 0.26 * (1.0 - rib) + 0.12 * v;
    return mix(c1, c2, mix(k, 0.2, melt));
  }
  if (uPattern < 7.5) { // satin: broad soft sheen bands
    // Long soft folds of light running down the cloth, drifting slowly sideways.
    float fold = 0.5 + 0.5 * sin((q.x * 1.0 + 0.18 * sin(q.y * 1.7)) * 6.2831853);
    return mix(c1, c2, smoothstep(0.5, 1.0, fold) * 0.28);
  }
  // floral: scattered five-petal flowers
  vec2 cell = floor(q);
  vec2 local = fract(q) - 0.5;
  float seed = hash21(cell);
  vec2 jitter = (vec2(hash21(cell + 7.7), hash21(cell + 3.1)) - 0.5) * 0.35;
  local -= jitter;
  float on = step(0.25, seed);
  float ang = atan(local.y, local.x) + seed * 6.28;
  float petal = 0.2 + 0.1 * cos(ang * 5.0);
  float inPetal = (1.0 - smoothstep(petal - aa, petal + aa, length(local))) * on;
  float center = (1.0 - smoothstep(0.07 - aa, 0.07 + aa, length(local))) * on;
  vec3 c = mix(mix(c1, c2, inPetal), c3, center);
  return mix(c, mix(c1, c2, 0.25), melt);
}

vec3 fabricColor(vec3 base) {
  if (uPattern < 0.5) return base;
  float footprint = max(length(dFdx(vPatUv)), length(dFdy(vPatUv)));
  return patternAt(vPatUv, footprint, base, uColor2, uColor3);
}
`;

function patch(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', 'attribute vec2 patUv;\nvarying vec2 vPatUv;\nvoid main() {')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPatUv = patUv;');
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', `${PATTERN_GLSL}\nvoid main() {`)
    .replace(
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
  vec3 fabricMul = vec3(1.0);
  #ifndef OUTLINE
    vec3 fabricBase = diffuseColor.rgb;
    diffuseColor.rgb = fabricColor(fabricBase);
    fabricMul = diffuseColor.rgb / max(fabricBase, vec3(0.02));
  #endif`,
    )
    .replace('material.shadeColor = shadeColorFactor;', 'material.shadeColor = shadeColorFactor * fabricMul;');
}

/** Adds the fabric shader on top of MToon's own compile hook and cache key (which carry its defines). */
function withFabric(material: MToonMaterial): void {
  const hook = material.onBeforeCompile;
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    hook.call(material, shader, renderer);
    patch(shader);
  };
  material.customProgramCacheKey = () => `${key()},garment-cloth2`;
}

/**
 * How much of a variant's colour reaches the screen. The world's key, fill and
 * environment add up to more than 1 on a lit face, so a colour used as-is burns
 * out to near white; this is the lit-side exposure that keeps a pastel a pastel.
 */
const LIT = 0.4;

/** The toon steps of cloth: crisper than her painted dress, so folds and limbs read. */
export const CLOTH_TOON = { shadingToony: 0.78, shadingShift: -0.2 } as const;

/**
 * The shade colour of a lit colour, the way anime cloth shadows read: a good
 * deal darker, a little more saturated, and turned toward violet-blue.
 */
export function shadeOf(color: THREE.Color, out = new THREE.Color()): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  const toViolet = hueDistance(hsl.h, 0.72);
  // Nudge the hue a fifth of the way (at most 0.07 of the wheel) toward violet; greys have no hue to turn.
  const turned = hsl.h + Math.sign(toViolet) * Math.min(0.07, Math.abs(toViolet) * 0.2);
  // Light, soft colours lose most of their saturation in shade (cream goes rosy grey, not brown); deep ones keep it.
  const keep = 0.55 + 0.5 * (1 - hsl.l);
  return out.setHSL((turned + 1) % 1, Math.min(1, hsl.s * keep + 0.02), hsl.l * 0.74, THREE.SRGBColorSpace);
}

/** Signed distance round the hue circle from `a` to `b`, in turns. */
function hueDistance(a: number, b: number): number {
  return ((b - a + 1.5) % 1) - 0.5;
}

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'emissiveMap',
  'shadeMultiplyTexture',
  'shadingShiftTexture',
  'matcapTexture',
  'rimMultiplyTexture',
  'outlineWidthMultiplyTexture',
  'uvAnimationMaskTexture',
] as const;

export interface ClothSpec {
  readonly colors: readonly string[];
  readonly fabric: Fabric;
  readonly outline: boolean;
  /** The avatar's own cloth material, whose toon settings to copy. */
  readonly template?: MToonMaterial | undefined;
}

/** Cloth materials for a mesh: the lit surface and (optionally) its outline, in `material` array order. */
export function createCloth(spec: ClothSpec): THREE.Material[] {
  const [base, second, third] = fabricPalette(spec.colors);
  const surface = spec.template ? spec.template.clone() : new MToonMaterial({ outlineWidthMode: 'worldCoordinates' as never, outlineWidthFactor: 0.0012 });
  surface.isOutline = false;
  surface.side = THREE.DoubleSide;
  for (const slot of TEXTURE_SLOTS) (surface as unknown as Record<string, THREE.Texture | null>)[slot] = null;
  surface.name = 'Garment cloth';
  const lit = new THREE.Color(base).multiplyScalar(LIT);
  surface.color = lit;
  surface.shadeColorFactor = shadeOf(lit);
  surface.shadingToonyFactor = CLOTH_TOON.shadingToony;
  surface.shadingShiftFactor = CLOTH_TOON.shadingShift;
  surface.giEqualizationFactor = 0.6;
  surface.parametricRimColorFactor = new THREE.Color(base).lerp(new THREE.Color('#ffffff'), 0.5).multiplyScalar(0.16);
  surface.parametricRimFresnelPowerFactor = 4;
  surface.parametricRimLiftFactor = 0.05;
  surface.rimLightingMixFactor = 0.6;
  surface.emissive = new THREE.Color(0, 0, 0);
  const info = PATTERN_INFO[spec.fabric.pattern];
  const uniforms = surface.uniforms as Record<string, THREE.IUniform>;
  uniforms.uColor2 = { value: new THREE.Color(second).multiplyScalar(LIT) };
  uniforms.uColor3 = { value: new THREE.Color(third).multiplyScalar(LIT) };
  uniforms.uPattern = { value: info.id };
  uniforms.uScale = { value: spec.fabric.scale ?? info.scale };
  withFabric(surface);
  surface.needsUpdate = true;
  const materials: THREE.Material[] = [surface];

  if (spec.outline) {
    const outline = surface.clone();
    outline.name = 'Garment cloth (Outline)';
    outline.isOutline = true;
    outline.side = THREE.BackSide;
    outline.outlineColorFactor = new THREE.Color(base).multiplyScalar(0.28);
    withFabric(outline);
    outline.needsUpdate = true;
    materials.push(outline);
  }
  return materials;
}
