# Customizing ORCA and Muse

## Add a module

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
- **Outfit:** add an entry to `OUTFITS`. Then add its segment coverage to `COVERAGE` and any garment meshes to `HipsWear`, `ChestWear` or `KneeWear` in `three/figure/Wardrobe.tsx`. TypeScript flags each switch that needs a case.
- **Unlockable:** set `unlock: '<achievement-id>'` on any catalog item.
- **Milestone:** add one line to `ACHIEVEMENTS` in `achievements.ts`. Base it on exploration or play, never on work volume.

## Add a pose or animation

Add a stance to `STANCES` in `three/poses.ts` and a matching entry to `POSES` in `catalog.ts`. For a state animation, edit its `case` in `computePose`. The pose tests check every state and stance for finite values and reduced-motion compliance.

## Add an environment

Add an id to `ENVIRONMENTS`, a palette to `PALETTES` in `world/WorldScene.tsx`, and a block of scene content keyed on that id.

## Re-skin

All colours, radii and layers are CSS custom properties in `src/design/tokens.css`. ORCA tokens are unprefixed, and Muse's identity uses `--muse-*`. Keep `--z-muse-canvas` below `--z-drawer` and `--z-modal`.

## Use Muse in another React app

Copy `src/activity`, `src/avatar`, `src/platform` and `src/design/overlays.ts`, then:

```tsx
connectMuse(activityBus, { home: 'Home', reports: 'Reports' }); // once at startup

<Layout>
  <Outlet />
  <FloatingMuse worldPath="/muse" />
  <MuseCanvasHost />
</Layout>
```

Call `useOverlayLayer(isOpen)` in your modals and drawers so Muse steps aside.
