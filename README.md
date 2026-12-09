# ORCA ✦ Scorpio Muse

ORCA is a small, modular workspace shell built with React and TypeScript. It comes with **Scorpio Muse**, a full-body 3D digital twin who follows you around the app and reacts to what you actually do in it.

Muse has two faces:

- **A floating companion** in the corner of every page. She greets you, explores when you change areas, works while you type, reads while a document is open, waits while something loads, perks up for notifications and celebrates when you tick off a task. She steps aside whenever a dialog opens.
- **Her own world** at `/muse`. It's an interactive 3D room with a mirror, a wardrobe, clickable props, an activity timeline and milestones that unlock new looks.

She is an anime-style VRM character. The current model is a stand-in: a VRoid Project sample that allows commercial use, modification and redistribution without credit. To use your own, export a `.vrm` from VRoid Studio and follow [Swap the character](docs/CUSTOMIZING.md#swap-the-character).

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

| Script | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Type-check and production build to `dist/` |
| `npm test` | Unit and component tests (Vitest) |
| `npm run e2e` | Browser tests (Playwright; run `npx playwright install chromium` once) |
| `npm run typecheck` | TypeScript only |

Append `?quality=low|medium|high` to any URL to force a rendering tier.

## How it fits together

```
 ORCA modules ──emit──▶ ActivityBus ──▶ Avatar engine (pure state machine) ──▶ Muse renderers
 (tasks, forms,          (typed events,     priorities · queue · dedupe ·         floating companion
  routes, idle…)          no user content)  timeouts · completion callbacks       world · mirror
                                     └────▶ Activity history (timeline, milestones, module time)
```

- **`src/activity`** holds the event contract, DOM emitters (focus, idle, visibility), `trackRequest` for slow async work, privacy-safe labels and local history.
- **`src/avatar/engine`** maps events to avatar states in one exhaustive switch. A pure `step()` function makes every decision, and a thin controller adds timers.
- **`src/avatar/three`** has one shared WebGL canvas, scissored into any number of `MuseView`s. It also holds the VRM loader and retargeting (`three/vrm`), jewelry attachments, the poses and the quality tiers.
- **`src/avatar/floating`** and **`src/avatar/world`** are the two experiences. Both read the same engine store.
- **`src/avatar/customization`** contains the typed catalog, milestones and persisted preferences.
- **`src/modules`** has the example ORCA modules: Home, Tasks, Library and Notifications.
- **`src/design`** holds the tokens, primitives and the overlay registry that floating chrome respects.

Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Recipes are in [docs/CUSTOMIZING.md](docs/CUSTOMIZING.md).

## What Muse reacts to

| ORCA event | Muse | Priority |
|---|---|---|
| App opened, or back after 30 min away | greeting | 3 |
| Route change | exploring | 2 |
| Text field focused | working (sustained) | 1 |
| Article open | reading (sustained) | 1 |
| Async work pending over 600 ms | thinking (sustained) | 2 |
| Tap on Muse or a world prop | interacting | 3 |
| Notification received | notification | 4 |
| Task completed | celebrating | 5 |
| No input for 60 s or tab hidden | idle | 0 |

She never infers mood, never scores productivity, and milestones never reward work volume.

## Privacy

- Events carry categories only: no titles, record contents, names or IDs. The TypeScript types enforce this.
- The timeline shows generic labels such as "Visited Tasks" or "Completed a task". Unknown module ids are never echoed.
- Everything is stored in your browser for 14 days and can be cleared from the Activity panel. There is no backend.

## Performance

- three.js loads lazily after first paint. The initial JS is about 110 kB gzipped.
- One WebGL context serves every view. Geometry is cached and shared between instances.
- The render loop stops when no view is mounted or the tab is hidden. Thumbnails render at 30 fps, or 24 on low tier.
- Low tier is chosen for software renderers, small touch screens and low-memory devices. It lowers resolution and drops decorative lights.
- `prefers-reduced-motion` removes spins, hops and oscillation, and poses snap instead of animating.
- Without WebGL, an SVG portrait driven by the same engine takes over.

## Browser support

Current Chrome, Edge, Firefox and Safari (desktop and mobile). WebGL2 is preferred, and WebGL1 works.

## License

[MIT](LICENSE)
