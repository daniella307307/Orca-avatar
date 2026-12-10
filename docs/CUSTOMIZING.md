# Customizing ORCA and Muse

## Add a module

ORCA ships with Me, Diary, Dreams, Inbox and the twin's world. To add another:

1. Create `src/modules/<name>/<Name>Page.tsx`.
2. Register it in `src/app/modules.ts` (`id`, `label`, `path`, `icon`).
3. Add a lazy route in `src/app/App.tsx`.

Navigation, "Visited …" timeline entries, the exploring animation and time tracking all pick it up from the registry.

## Make Muse react to something new

```ts
import { activityBus } from '../activity/bus';
import { trackRequest } from '../activity/emitters';

activityBus.emit({ type: 'task.completed' });           // celebrate
await trackRequest(activityBus, fetch('/api/report'));   // "thinking" if it takes over 600 ms
```

Form focus is detected automatically. For a brand-new kind of activity:

1. Add a variant to `ActivityEvent` in `src/activity/events.ts`. Keep it to categories, never free text.
2. Run `npm run typecheck`. It fails in exactly two places: `intentFor` (`src/avatar/engine/mapping.ts`) and `describeActivity` (`src/activity/labels.ts`). Map the event in both.
3. Add a row to the mapping test in `src/avatar/engine/machine.test.ts`.

## Add wardrobe items

- **Colour:** add a swatch to `OUTFIT_COLORS`, `HAIR_COLORS` or `SKIN_TONES` in `catalog.ts`.
- **Outfit, hairstyle, shoes:** these change mesh shape, so they need a model with those parts. They stay hidden while `CHARACTER.swappable` says the model can't change them.
- **Jewelry or accessory:** add the item to `catalog.ts`, its meshes to `three/accessories.tsx`, and an anchor bone in `ANCHORS`.
- **Unlockable:** set `unlock: '<achievement-id>'` on any catalog item.
- **Milestone:** add one line to `ACHIEVEMENTS` in `achievements.ts`. Base it on exploration or play, never on work volume.

## Add a pose or animation

Add a stance to `STANCES` in `three/poses.ts` and a matching entry to `POSES` in `catalog.ts`. For a state animation, edit its `case` in `computePose`. The pose tests check every state and stance for finite values and reduced-motion compliance.

## Add an environment

Add an id to `ENVIRONMENTS`, a palette to `PALETTES` in `world/WorldScene.tsx`, and a block of scene content keyed on that id.

## Re-skin

All colours, fonts, radii and layers are CSS custom properties in `src/design/tokens.css`: a pastel palette (`--lilac`, `--pink-soft`, `--mint-soft`, `--butter-soft`, `--sky-soft`), Fredoka and Nunito from Google Fonts, and a drifting star layer (`--sparkle-a`, `--sparkle-b`, switched off under `prefers-reduced-motion`). ORCA tokens are unprefixed, and the twin's dreamy night world uses `--muse-*`.

## Add a vibe or favourite

Add a row to `VIBES` or `FAVORITE_SLOTS` in `src/me/profile.ts`. The profile card, sanitizer and types follow from the table. For a vibe tint on the Me hero, add a `[data-vibe='…']` rule in `src/modules/me/me.module.css`. Keep `--z-muse-canvas` below `--z-drawer` and `--z-modal`.

## Use Muse in another React app

Copy `src/activity`, `src/avatar`, `src/platform` and `src/design/overlays.ts`, then:

```tsx
connectMuse(activityBus, { me: 'Me', reports: 'Reports' }); // once at startup

<Layout>
  <Outlet />
  <FloatingMuse worldPath="/muse" />
  <MuseCanvasHost />
</Layout>
```

Call `useOverlayLayer(isOpen)` in your modals and drawers so Muse steps aside.

## Swap the character

1. In VRoid Studio, build her and export VRM (0.x or 1.0).
2. Shrink the textures: `node tools/optimize-vrm.mjs my-muse.vrm public/models/my-muse.vrm`. It keeps every VRM extension.
3. Point `modelUrl` in `src/avatar/customization/character.ts` at `/models/my-muse.vrm`. Set `swappable` for the parts your model can actually change.
4. Check the jewelry: anchors in `three/accessories.tsx` are fitted to the stand-in's bones and may need small offsets.

Poses, expressions, colours, jewelry and the activity engine carry over unchanged.
