# ORCA you

ORCA is a small, modular, whimsical app that is all about *you*, built with React and TypeScript. It comes with a full-body 3D anime digital twin (**Muse** until you rename her) who follows you around and reacts to what you actually do in it.

The app is a pastel dreamscape with five little places:

- **Me** (`/`) greets you by name, holds your profile (about you, your chosen vibe, favourites) and shows you in numbers.
- **Diary** (`/diary`) is for short entries with stickers. They stay on this device and never reach the activity history.
- **Dreams** (`/dreams`) is for wishes and goals. Ticking one off makes your twin celebrate.
- **Inbox** (`/inbox`) holds little notes from ORCA.
- **Your twin's world** (`/muse`) is her 3D pastel atelier, with a fashion runway.

Muse has two faces:

- **A floating companion** in the corner of every page. She greets you, explores when you change areas, works while you type, reads while you open a diary entry, waits while something loads, perks up for inbox notes and celebrates when a dream comes true. She steps aside whenever a dialog opens.
- **Her own world** at `/muse`. It's a pastel fashion atelier with a runway, full-length mirrors, a vanity, a wardrobe wall and clickable props. Camera buttons (front, three-quarter, side, back, face, shoes) and drag, pinch or arrow keys let you inspect her, and the Runway button sends her down the catwalk. Her **wardrobe** is real 3D clothing generated from her own body: try pieces on with a click, mix tops, bottoms, shoes and accessories, undo, save outfits and collections, compare two looks side by side, and send her down the runway in each. Designs you make live in the gitignored `wardrobe-private/` folder, so a fresh clone shows the built-in pieces ([how to add your own](docs/CUSTOMIZING.md#add-wardrobe-items)). An activity timeline and milestones unlock new looks. Three other rooms (lilac studio, moonlit loft and a twilight terrace) are one tap away.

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
| `npm run typecheck` | TypeScript only, for the web app and the desktop shell |
| `npm run desktop` | Build, then run the Electron desktop app from this checkout |
| `npm run desktop:deb` | Build the Linux `.deb` into `desktop/release/` |
| `npm run e2e:desktop` | Live tests that launch the built desktop app (Playwright `_electron`) |

Append `?quality=low|medium|high` to any URL to force a rendering tier.

## Desktop app

The same app runs in Electron on Linux, with a tray icon and an optional start on login. It is built and tested on Ubuntu with GNOME on Wayland.

```bash
npm run desktop       # builds, then opens ORCA with its tray icon
npm run desktop:deb   # builds desktop/release/orca_<version>_amd64.deb
```

- `npm run desktop` passes `--no-sandbox` because Ubuntu 23.10 and later block Electron's sandbox until AppArmor allows it. The `.deb` installs that rule, keeps the sandbox on, and passes `--ozone-platform=x11` on every launch. To try the package, run `sudo apt install ./desktop/release/orca_*.deb` yourself.
- Closing the window keeps ORCA in the tray. Use the tray menu to open the world again, to turn "Start on login" on or off, or to quit. A second launch of `orca` shows the existing window instead of starting another copy.
- `orca --hidden` starts in the tray with no window. `orca --toggle` shows the window.
- "Start on login" is off until you tick it. It writes `~/.config/autostart/com.orca.app.desktop`, and only works in the installed app.
- The browser app is unchanged and does not need any of this.

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#desktop-shell) and [ADR 0001](docs/adr/0001-desktop-shell.md).

## How it fits together

```
 ORCA modules ──emit──▶ ActivityBus ──▶ Avatar engine (pure state machine) ──▶ Muse renderers
 (dreams, diary,          (typed events,     priorities · queue · dedupe ·         floating companion
  routes, idle…)          no user content)  timeouts · completion callbacks       world · mirror
                                     └────▶ Activity history (timeline, milestones, module time)
```

- **`src/activity`** holds the event contract, DOM emitters (focus, idle, visibility), `trackRequest` for slow async work, privacy-safe labels and local history.
- **`src/avatar/engine`** maps events to avatar states in one exhaustive switch. A pure `step()` function makes every decision, and a thin controller adds timers.
- **`src/avatar/three`** has one shared WebGL canvas, scissored into any number of `MuseView`s. It also holds the VRM loader and retargeting (`three/vrm`), jewelry attachments, the poses and the quality tiers.
- **`src/avatar/floating`** and **`src/avatar/world`** are the two experiences. Both read the same engine store.
- **`src/avatar/customization`** contains the typed catalog, milestones and persisted preferences.
- **`src/me`** holds your profile (`orca.me.v1`): name, twin name, about, vibe and favourites. Strings are length-capped and sanitized on load.
- **`src/modules`** has the modules: Me, Diary, Dreams and Inbox.
- **`src/design`** holds the tokens, primitives and the overlay registry that floating chrome respects.

Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Recipes are in [docs/CUSTOMIZING.md](docs/CUSTOMIZING.md).

## What Muse reacts to

| ORCA event | Muse | Priority |
|---|---|---|
| App opened, or back after 30 min away | greeting | 3 |
| Route change | exploring | 2 |
| Text field focused | working (sustained) | 1 |
| Diary entry opened | reading (sustained) | 1 |
| Async work pending over 600 ms | thinking (sustained) | 2 |
| Tap on Muse or a world prop | interacting | 3 |
| Inbox note received | notification | 4 |
| Dream ticked off | celebrating | 5 |
| No input for 60 s or tab hidden | idle | 0 |

She never infers mood, never scores productivity, and milestones never reward work volume.

## Privacy

- Events carry categories only: no titles, record contents, names or IDs. The TypeScript types enforce this.
- Your diary entries, dreams, name and favourites are stored only in this browser and never enter the activity history. The timeline shows generic labels such as "Visited Dreams" or "Wrote something". Unknown module ids are never echoed.
- Activity history is kept for 14 days and can be cleared from the Activity panel. There is no backend.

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
