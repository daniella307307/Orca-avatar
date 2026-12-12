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

Her clothes are real 3D garments generated in the browser from a small JSON *recipe*: tops and bottoms are cut from her own body and follow its skeleton, skirts, coats, shoes, hats, bags and jewellery are built procedurally, and makeup is painted onto her face. See [ADR 0002](adr/0002-wardrobe-rendering.md) for how it works and [ADR 0003](adr/0003-closet-and-try-on.md) for the closet.

- **Your own items** go in `wardrobe-private/items/*.json`. That folder is gitignored, so your designs never reach GitHub; a fresh clone shows only the built-in pieces. Each file is one item:

  ```json
  {
    "id": "mine/striped-tee",
    "name": "Striped tee",
    "slot": "top",
    "covers": [],
    "categories": ["casual"],
    "aesthetics": ["casual-chic"],
    "hides": ["chest", "belly"],
    "asset": {
      "kind": "generated",
      "recipe": {
        "shape": "shell",
        "regions": ["shoulders", "chest", "belly", "upper-arms"],
        "sleeve": "short",
        "fabric": { "pattern": "stripes" }
      }
    },
    "variants": [{ "id": "navy", "name": "Navy stripe", "colors": ["#f6f1e7", "#1f2a4d"] }]
  }
  ```

  - `id` is `<folder>/<name>` in lowercase with dashes. `slot` is one of `SLOTS` in `src/wardrobe/types.ts`; `covers` lists other slots it replaces (a dress covers `top` and `bottom`); `hides` lists body regions fully under it.
  - `categories` and `aesthetics` come from `CATEGORIES` and `AESTHETICS` in the same file; the boutique filters on them.
  - `variants` are colourways: `colors[0]` is the main colour, the rest are pattern or trim colours.
  - The recipe shapes (`shell`, `skirt`, `outer`, `shoe`, `rigid`, `composite`), their options and defaults are typed in `src/wardrobe/generate/recipe.ts`. Makeup uses `"asset": { "kind": "face-layer", "layer": { "area": "lips", "opacity": 0.6 } }`.
- **Check your files:** `npx vitest run src/wardrobe` parses every private item and wears it onto the default outfit; a malformed file fails with its name. In dev, the console also warns about files it skipped. `node scripts/wardrobe-coverage.mjs` prints how many items each category × aesthetic has.
- **Preview one outfit:** in dev, add `?outfit=<url-encoded JSON outfit>` to `/muse`, for example `{"base":{"item":"builtin/base-innerwear","variant":"default"},"hair":{"item":"builtin/stand-in-hair","variant":"default"},"top":{"item":"mine/striped-tee","variant":"navy"}}`.
- **Built-in items** (shipped in the repo) live in `BUILTIN_ITEMS` in `src/wardrobe/registry.ts`.
- **Colour swatches** for her hair and skin, and the stand-in dress colourways, are in `catalog.ts`.
- **Unlockable:** set `unlock: '<achievement-id>'` on an item.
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
3. Point `modelUrl` in `src/avatar/customization/character.ts` at `/models/my-muse.vrm`.
4. Check the wardrobe: generated garments follow any VRoid-style body, but the built-in dress, shoes and hair items name the stand-in's VRoid materials, and bone-mounted pieces (jewellery, hats, bags) are fitted to the stand-in's measured bones and may need small offsets.

Poses, expressions, colours and the activity engine carry over unchanged.

## Rename the desktop app

The app id `com.orca.app` and the name `ORCA` appear in a few places that must agree:

- `package.json`: `desktopName` (`com.orca.app.desktop`), `name`, `description`.
- `desktop/electron-builder.yml`: `appId`, `productName`, `executableName`.
- `desktop/src/shell/autostart.ts`: `APP_ID`, and the `Name=` and `Icon=` lines of the autostart entry.
- `desktop/src/main.ts`: `app.setName`.
- `desktop/assets/orca.png` (512 px app icon) and `tray.png` (tray icon).

The `.desktop` file takes its name from `desktopName`, so the portal id, the window class and the autostart entry stay in step. Keep it reverse-DNS: GNOME rejects anything else for portal features.

