# ADR 0002: Wardrobe rendering

Status: accepted. Plan: `docs/plan/personal-world-and-companion.md` (2.3 to 2.6, Phase 2).

## Context

The closet needs real wearable 3D clothing on her VRM, not clothing images. The
garments are made by us as data (recipes) and must not be committed: the private
catalog lives in the gitignored `wardrobe-private/`. The stand-in body is a
VRoid-style VRM with one 166-joint skeleton shared by face, body and hair.

## Decision

1. **Recipes, not meshes.** A garment is a small JSON `GarmentRecipe`
   (`src/wardrobe/generate/recipe.ts`): `shell`, `skirt`, `outer`, `shoe`,
   `composite` or `rigid`. `parseRecipe` is strict: a present but invalid field
   rejects the item, an absent one takes a default.
2. **Fit by cutting the body.** Shell, outer and shoe garments are generated from
   her own skin: weld the body triangles, keep the regions the recipe names, clip
   them exactly against per-vertex fields (hem, sleeve, neckline, straps), push
   them out along normals and roll the edges. Skin weights are copied from the
   body, so cloth deforms exactly like skin with no extra rigging, and a garment
   fits her by construction. Skirts are analytic rings with authored weights
   because LBS cannot make a flared skirt from skin.
3. **One region classifier** (`regions.ts`) serves the generator and body hiding:
   an item's `hides` regions drop those body triangles (`BodyMask`), so skin never
   pokes through cloth.
4. **Rigid items** (hats, bags, glasses, jewellery, hair accessories) are primitive
   part lists mounted on normalized VRM bone nodes.
5. **Fabric in the shader.** Patterns (solid, stripes, gingham, plaid, polka,
   denim, knit, satin, floral-simple) are computed from the bind-pose position,
   triplanar, inside a patched `MToonMaterial`, so no textures are authored or
   shipped. We wrap MToon's `onBeforeCompile` and cache key; replacing them drops
   its defines.
6. **Makeup** is painted on a canvas copy of the face skin texture.
7. **Rig and caching.** `WardrobeRig` resolves an outfit, builds each garment once
   per (item, variant), evicts unworn ones beyond 12 and exposes the rendered ids
   on `document.documentElement.dataset.wardrobeItems` for tests.
   `?outfit=<JSON>` is a dev-only override (`import.meta.env.DEV`).

## Consequences

- Garments are always fitted and cost no download; generation is a one-off per
  item and variant (timings in the PR).
- LBS cannot push cloth: skirts can clip legs in wide strides; loose sleeves do not
  swing. Physics is out of scope.
- The stand-in's feet are modelled in a platform posture, so flat shoes are filled
  wedges, and the sole carries a measured toe tilt (`TOE_TILT`) for the idle pose.
- Patterns are wrapped per limb (see Quality pass), so they close without seams, but a vertex on a limb junction is duplicated.
- Hairstyle swaps are not supported; hair accessories are.

## Quality pass (fit, shading, pattern, props)

- **Fit.** Shells are relaxed outward only (`relaxOutward`): each vertex may move
  along its own normal, toward its neighbours, never inward, so the under-bust,
  cleavage, gluteal cleft and crotch bridge like stretched cloth and nothing can
  sink into the layer below. `drape` (0..1, default 0.7) sets how much. Loose
  layers add a second, wide-reach pass so they never lie inside snug ones.
- **Skirts** hang from the hip: rows bunch at the waist, the section squares off at
  the hips, the cloth falls vertically, pleats are a pressed triangle wave with an
  uneven hem, and weights are hips plus thighs only (never shins). Tier seams are
  closed. Outers may carry `length` (thigh..ankle): the same skirt builder gives an
  open-front panel under the jacket body.
- **Shading** is toon with a hue-shifted shade, rim light and outlines matching the
  body. Colour is scaled (`LIT`) so the strong stage lights do not burn pastels out.
- **Patterns** use per-limb wrapped coordinates in metres, quantised to whole
  repeats around each limb (no seam, no triplanar blend), with real-world scales
  (`fabric.scale`; plaid scale is per band, sett = 4x) and a fade-out to the mean
  colour when the cell is smaller than a pixel.
- **Body skin.** `skinClean` paints the stock map's stockings, underwear ties,
  frill beads and backdrop out of a copy of the texture at load (guarded by a
  probe, restored on dispose), and `BodyMask` hides a hidden region's triangle only
  where a garment actually lies over it, so no hole opens onto the hair behind a
  strapless top. The base layer's pieces are hidden when a worn item hides the
  regions they cover.
- **Props** are tubes and primitives in the spine or head frame, laid on the
  measured trunk (`TRUNK` table) or hair ellipsoid, not on an arm bone.
- **Makeup** colours are divided by the skin tint before painting so deep skin
  tones do not turn them brown.
- Known gaps: shoe heel height is fixed by the stand-in's platform feet; hood and
  coat collars can show small gaps at the neck back; makeup under a squinting or
  open-mouthed expression is only partly visible.

## Layering (inner garments under outerwear and bottoms)

Drape and looseness push cloth off the body, so two garments cut from the same
skin used to cross each other: a sweater showed through an open blazer, a blouse
through a pencil skirt. Layers are now ordered `base, legwear < top < bottom,
dress < outerwear`, and the order is enforced three ways, all cached with the
item and variant:

- **Tight positions** (`generate/tight.ts`). For any finished mesh, each vertex
  walks against its normal to the skin it hangs over (then a wider walk, then the
  nearest skin) and gives up its height down to `TIGHT_OFFSET` (3 mm). This is
  computed lazily by `GarmentObject.press` and kept as a second `position`
  attribute; the draped positions stay as the default.
- **Press zones.** `ViewRig.layer` gives every worn generated garment the zones
  that apply: under outerwear a garment eases from loose at the outer's hem to
  pressed `TIGHT_EASE` (5 cm) above it, so a long tee still hangs below a short
  jacket; a top under a bottom is pressed from just above the waistband down, as if
  tucked. Zones are re-blended only when their heights change.
- **Standoff and depth.** Outers keep at least `OUTER_MIN_OFFSET` (22 mm) off the
  skin, so they always clear a pressed layer, and each layer's materials carry a
  `polygonOffset` by rank so the outer layer wins any depth tie.

`layering.test.ts` asserts the invariant on catalog recipes when
`wardrobe-private` is present (stand-in recipes otherwise): the pressed inner
layer stays within a few mm of the skin and the outer median stays above it by a
clearance, for outerwear x tops, and a tucked blouse stays inside a pencil skirt.
Limits: skirts and other shapes that do not follow the skin are left alone, and a
jacket's open front shows whatever is under it, which is the point.

Layer rules (`generate/layers.ts`, `planLayers`): the base layer is always the
innermost cloth (pressed to a 2 mm floor whenever worn); only tops and dresses
are pressed under what covers them (5 mm floor); trousers and leggings keep their
own surface, since pressing them sank them into the base layer and the skin;
skirts are held inside the outline of the jacket or top over them (eased back out
over 25 cm below its hem); a top's optional `tuck` ('in'/'out', default out when
`looseness` >= 0.5) decides whether it hangs over the bottom, and a top ending
within 8 cm below a jacket's hem is tucked instead of showing as a dark band.
Layers use a constant `polygonOffset` only (a slope term tears outerwear).
`layerGuard.test.ts` builds every stack in the 12 looks plus a tops x outerwear
matrix as the rig does and asserts containment, floors and base-innermost, and
that the same check fails on a sabotaged stack with trousers pressed flat.

Related fixes in this pass: loose wide legs hang straight from the hip (the wide
relax pass is upper body only), a skirt worn with a bodice starts just inside it
(`tuck`), and pleated hems wobble less.

## Alternatives rejected

- Image planes or textures on the body: not wearable.
- Authoring GLB garments by hand: not extensible by us at wardrobe scale, and the
  assets would have to be committed or distributed.
- Cloth simulation: too heavy for the target frame budget.
