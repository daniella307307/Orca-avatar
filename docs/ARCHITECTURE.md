# Architecture

## Data flow

1. **Emit.** Modules and DOM emitters publish `ActivityEvent`s on an `ActivityBus` (`src/activity`). An event is a small tagged union. The type has no field that could hold user content.
2. **Decide.** `connectAvatarEngine(bus)` feeds each event into `step(machine, input)` (`src/avatar/engine/machine.ts`). `step` is pure, and returns the same object when nothing changes, so subscribers aren't woken needlessly.
3. **Render.** `useAvatarEngine` is a Zustand store holding `{ state, token, since }`. The 3D figure reads it inside `useFrame`, so animation never re-renders React. DOM chrome (status dot, speech bubble) subscribes with narrow selectors.
4. **Remember.** `connectHistory(bus)` folds the same events into a local timeline, the set of visited modules, interactions and active time per module.

## State machine

```
            ┌──────── performing (one-shot) ────────┐
 event ───▶ │ greeting · exploring · interacting ·  │──finished/timeout──▶ queued? ──▶ play it
            │ notification · celebrating            │                        │
            └────────────────────────────────────────┘                        ▼
                         ▲ higher priority interrupts              sustained fallback:
                         │ lower/equal → queue (keep best)         conversation > idle while away > thinking > working > reading > idle
```

- **Priorities** live in `states.ts`. A one-shot interrupts only a strictly lower one-shot.
- **Queue** holds one slot. It keeps the more important waiting performance, and the newer one on ties.
- **Dedupe:** an event with the same key inside 1.2 s is ignored. Keys include the module, target or category.
- **Lifecycle:** sustained states (`working`, `reading`, `thinking`) end on their matching `*.ended` or `request.settled` event, and expire after 15 min, 15 min or 60 s as a safety net.
- **Completion callbacks:** `onPerformanceEnd(cb)` receives `{ state, token, reason: 'finished' | 'interrupted' }`. Renderers with authored clips can end a performance early with `reportClipFinished(token)`.
- **Idle:** `user.idle` clears sustained activity and the queue.

## Rendering

- `MuseCanvasHost` mounts one `<Canvas>`, fixed to the viewport, with `pointer-events: none` and `z-index: 45` (`--z-muse-canvas`). That places it above floating chrome and below drawers (100) and modals (110).
- `MuseView` is a DOM box that drei's `<View>` scissors into the shared canvas. Each view has its own camera, lights and scene, plus a `MuseVrm` that reads the shared engine.
- Views register as `hero` (the world) or `mini` (companion, mirror). Hero views get the full frame rate. Mini-only pages render on demand at `idleFps`.
- Round views use `CircleMask`, a camera-facing ring that writes transparent pixels, because WebGL ignores CSS `border-radius`.
- `FloatingMuse` unmounts its view while any overlay is open (`useOverlayLayer`), so the canvas can never draw over a dialog.

## The world (`src/avatar/world`)

- **Palettes and rooms.** `palettes.ts` has one typed `Palette` per environment. `environments.tsx` maps each environment id to `{ palette, Scene, standY }` (`ENVIRONMENT_SCENES`). Adding a room means adding a palette, a scene and a registry row. The default is `pastel-atelier`; `preferences.ts` migrates version 0 saves into it once.
- **The atelier** (`scene/`) is composed from small procedural pieces: `Room` (shell, sky), `Runway`, `Furniture`, `Decor`, `Mirror`, `Rig` (spot truss), `Lighting`. Geometry is cached (`three/geometry.ts`) and compound props are merged (`merged.ts`) to keep draw calls low.
- **Quality tiers** (`three/capabilities.ts`) add `shadows` and `reflections`. High: soft shadows from the key spot and planar mirror reflections. Medium: baked contact shadows and a cheaper floor reflection. Low and SwiftShader: neither. `?shadows=` and `?reflections=` override a tier for profiling.
- **Reflections** (`scene/Reflection.tsx`) are a throttled planar pass. Decor wrapped in `ReflectCull` is hidden during the pass, matrix updates are paused, and the VRM's toon materials are swapped for unlit stand-ins (`three/reflectionLod.ts`). Floating and mini views never render the atelier.
- **Camera.** `camera.ts` holds the presets, limits and a zustand store; `CameraDirector` drives drei `CameraControls` bound to the stage element, and `StageControls` is the on-screen toolbar. Reduced motion turns glides into cuts.
- **Runway show.** `runway.ts` is a pure state machine: `planShow` builds phase durations from a path, and `showAt(plan, elapsed)` returns position, heading and gait. `walkPose` in `three/poses.ts` is the bounded catwalk gait. `runwayShow.ts` holds the store and a sampler that `MuseVrm` reads each frame, so no React render happens per frame. With reduced motion the show cuts between her mark and the end of the runway.
- Tone mapping is `NeutralToneMapping` canvas-wide, because ACES greys out pastels.

## The character

`MuseVrm` (`three/vrm/`) loads the VRM named in `customization/character.ts`:

- The model downloads once. Each view parses its own instance, because a scene object can have only one parent, and disposes it on unmount.
- Poses (`poses.ts`) are pure functions from `(state, stance, time)` to 17 joint rotations, an expression, a prop and a sparkle flag. They are authored with arms hanging down. `retarget.ts` maps them onto the VRM's T-pose humanoid rig, and a test checks that every arm segment keeps its authored direction. She eases toward each target frame, which crossfades every transition.
- Expressions use VRM 1.0 preset names (`relaxed`, `happy`, `surprised`, the five vowels, `blink`). When a model loads, each is matched to the model's own expression ignoring case, because a VRM 0.x model has no `surprised` preset and names its own. Gaze drives the VRM look-at. Spring bones move her hair.
- `tint.ts` recolours skin, hair and the stand-in's built-in dress and shoes by VRoid material names, relative to each texture's average colour, so shading and detail survive. It always starts from the original colours.
- Held props are mounted on bones (`accessories.tsx`).

## The wardrobe

What she wears is an `Outfit` (slot → item + colourway) held by the closet store (`src/wardrobe/closet.ts`, `orca.closet.v1`), with undo, saved outfits, collections and favourites. A pure resolver applies slot and `covers` conflicts. The closet's data, its parser and its undoable `step` are pure (`closetData.ts`), so main edits the same stored value for her `try_item` and `wear_saved_outfit` tools ([ADR 0012](adr/0012-wardrobe-tools.md)). Each `MuseView` can wear its own outfit, which is how compare works.

Items come from two places: built-ins in `src/wardrobe/builtins.ts`, and AI-designed recipes in the gitignored `wardrobe-private/items/`. `src/wardrobe/generate/` turns a recipe into a skinned mesh on her skeleton (cut from her body, or procedural), cached per item and colourway. `three/wardrobe/` mounts them, hides the skin under them, layers inner cloth under outer cloth, paints makeup onto the face texture, and draws them with toon shading and outlines matching the body. Details: [ADR 0002](adr/0002-wardrobe-rendering.md), [ADR 0003](adr/0003-closet-and-try-on.md).

## Persistence

All stores persist through `src/platform/storage.ts`. In a browser that is a `localStorage` wrapper that never throws and falls back to memory. In the desktop app it is the window's copy of main's shared state (see below). Point `jsonStorage` at a server-backed `StateStorage` to sync across devices. Stored looks, outfits, your profile, diary entries and dreams pass through sanitizers (`parseLook`, `parseCloset`, `parseProfile`, `parseEntries`, `parseDreams`), so tampered or outdated data degrades to defaults.

## Desktop shell

`desktop/` holds the Electron app (decision and measurements: [ADR 0001](adr/0001-desktop-shell.md)). It wraps the same `dist/` build; the renderer code does not change.

- `desktop/src/main.ts` wires the shell. `desktop/src/shell/` has one file per job: `appProtocol.ts` (the `app://orca/` handler), `csp.ts`, `security.ts`, `world.ts` and `companion.ts` (the two windows), `placement.ts` (where the companion opens), `settings.ts` (the shell's own kv rows), `tray.ts`, `autostart.ts`, `keybinding.ts` (the GNOME shortcut), `launch.ts` (command-line flags), `ipc.ts`.
- `desktop/src/reminders/` fires reminders with every window closed: `model.ts` (states, limits, validation), `scheduler.ts` (Electron-free), `notify.ts` (the Electron notification).
- `desktop/src/assistant/` is her conversation engine ([ADR 0005](adr/0005-conversation-engine.md)), Electron-free: `engine.ts` (the turn loop), `claude.ts` (the Claude provider and request body), `openrouter.ts` (the OpenRouter provider, which translates the same request to OpenAI-style messages and the reply back, [ADR 0013](adr/0013-openrouter-provider.md)), `scripted.ts` (the scripted provider for tests and e2e), `provider.ts`, `prompt.ts` (persona, frozen prefix, context note), `tools.ts`, `dreams.ts`, `wardrobe.ts` (her wardrobe editor), `names.ts` and `persisted.ts` (what the dreams and wardrobe editors share), `credentials.ts`, `assistant.ts` (what IPC calls), `history.ts`, `time.ts`, `smoke.ts`. The persona is `desktop/assistant/persona.md`.
- `desktop/src/voice/` is voice ([ADR 0006](adr/0006-voice.md)), Electron-free except `process.ts`: `machine.ts` (the transition table over the phases), `controller.ts` (carries out its effects), `sentences.ts` and `transcript.ts`, `catalog.ts` and `store.ts` (the models and their downloads), `protocol.ts` (the messages to and from the speech process), `engine.ts` with `sherpa.ts` and `scripted.ts` (the engine seam), `worker.ts` (the speech process's entry, bundled to `desktop/out/voice.js`), `trayItems.ts`, `bench.ts`. The companion's side is `src/voice/` (capture, playback, the voice page).
- `desktop/src/state/` is the single writer: `db.ts` (the SQLite file), `hub.ts` (writes, broadcasts, history, relay), `presence.ts`, `records.ts` (parses what pages send).
- `desktop/src/preload.ts` runs in the sandbox and exposes only `window.orca`.
- `src/platform/contract.ts` is the one typed contract for the IPC channels and `window.orca`. `src/platform/index.ts` picks the web or desktop `Platform` by whether `window.orca` exists. The browser build has no desktop members, so desktop-only UI hides itself.
- `node desktop/build.mjs` bundles main and preload with Vite into `desktop/out/` (gitignored). `tsc -b` type-checks them with the web app. Vite bundles everything, so the package ships no `node_modules`.

**`app://orca/`** serves `dist/` with explicit MIME types and a fallback to `index.html` for routes. It refuses `..` (also percent-encoded), NUL bytes and symlinks that leave `dist/`. Every response carries the CSP in `csp.ts`. Each source in it is one the world needs: removing it made violations appear. The one outside dependency is Google Fonts, which `index.html` loads.

**Windows.** Closing the world window destroys it (about 360 MiB freed). The app stays in the tray until Quit. `--hidden` starts with no world window, and a second instance shows the world. `--toggle` shows or hides the companion.

**Shared state.** Main is the only writer ([ADR 0004](adr/0004-shared-state.md)). It keeps one SQLite file, `$XDG_DATA_HOME/orca/orca.db`, with a `kv` table and a schema version. Each store's JSON is one row under its usual key. The preload takes a snapshot before page scripts run, so reads stay synchronous. Writes go to main in order. Main commits them, acks the writer and broadcasts to the other windows, whose store for that key rehydrates. Activity history is folded in main from every window's records with the same pure reducer (`src/activity/historyLog.ts`); the window's history store only reads. Main relays records between windows for the avatar engines and decides when the person is away (every window idle).

**Companion.** `companion.html` is a second Vite entry (`src/companion/`): her canvas at the low tier, her bubble and a drag handle, with no router or modules. Her window is frameless, transparent, always on top, on every workspace and out of the taskbar. Hiding keeps the window. Her visibility, position and the greeting setting are `shell.companion.*` rows.

**Security.** `contextIsolation`, `sandbox` and `webSecurity` are on, `nodeIntegration` is off. Every permission request is denied. New windows are denied, and navigation away from `app://orca` is blocked (https links open in the system browser). IPC handlers answer only frames whose URL is `app://orca/...`.

**Voice.** Main owns it too. Speech is processed in a separate utility process (`orca-voice`) that main starts when voice is turned on and kills when it is turned off; audio goes microphone, companion page, main, process, and her voice comes back the same way. The companion page only follows `VoiceStatus`: it holds the microphone whenever the status's `microphone` is not `none`. That covers listening, talking with interrupting on, waiting for "Hey Orca", and Test microphone; [ADR 0011](adr/0011-interruption-wake-word-and-voice-settings.md) lists exactly when each applies. It plays what it is sent while she is speaking. It drops the microphone and her voice otherwise. The permission handler grants audio to her window alone, while voice is on. The addon ships unpacked from the asar. Details: [ADR 0006](adr/0006-voice.md).

**Reminders.** Main owns them in a `reminders` table (schema 2) and fires them from the tray alone: one timer to the soonest, a one-minute re-check, and a re-check on resume and unlock. A fired reminder becomes a notification, an inbox entry (main writes the inbox store's row) and a relayed `notification.received`; with no window on screen her line waits for the next window. The inbox section talks to main through `window.orca.reminders` and is absent in the browser build. Details: [ADR 0004](adr/0004-shared-state.md#phase-4c-reminders-notifications-and-the-summon-shortcut).

**Chat.** Main runs the conversation: a local tool loop over Claude's Messages API, or OpenRouter's chat completions when the person chooses its free models, streamed, with the history in SQLite (schema 3: `conversations`, `turns`, `messages`; schema 5 adds `closed_at`, and at most one conversation is open). Every request replays the stored conversation byte for byte and appends, so preserved thinking and the prompt cache see an unchanged prefix; the time and time zone, names, the mode and when it began, the app word, the focus line, her memories or the memory-paused line, the mood-off line and whether a message was said aloud go in appended `role: "system"` notes. The persona and the twelve tools are a frozen prefix with a cache breakpoint; a conversation is bound to its persona version, prefix hash and model, and a message starts a new one after 6 idle hours or once it is closed. Tools run in main with hand-checked input: reminders through the 4c scheduler, dreams and what she wears through the hub, `set_mode` through the context service, `remember` and `forget` through the memory service. The credential (environment, a key encrypted with the OS keyring, or `ant auth login`, first found wins) never leaves main. The companion's chat button grows her window into the chat (`src/companion/chat/`); numbered turn events reach every window, a window that opens mid-turn starts from main's view of the turn so far, and her thinking pose follows the events. Retention runs at start, hourly and on wake. Details: [ADR 0005](adr/0005-conversation-engine.md).

**Context and memory.** Main owns them too. `desktop/src/context/context.ts` keeps the mode, the privacy switches and pauses, and the last 20 context events in `orca.mode`, `orca.privacy` and `orca.context-log`, keys only main writes. `desktop/src/context/memory.ts` keeps memories in the `memories` table (schema 4), and only her `remember` tool adds one. Windows reach them through `window.orca.context` and `window.orca.memory`: the mode control in her chat, the `/privacy` page with the log, and the `/memory` page. The tray and her `set_mode` tool also set the mode, and she answers each change with one line in every window. While modes are on and context is not paused, each turn's note gives Claude the mode as one word and when it was chosen. It lists the memories in a conversation's first note and again after an Undo, the end of a pause, a change to the mood switch or a restart, never while memory is paused. An edit, a delete, Forget everything or a memory pause ends the conversation through `newChat`. Her `forget` closes it without starting the next one, so her reply can finish. Details: [ADR 0008](adr/0008-context-and-memory.md).

**Focus.** Main owns a focus session too, and only the person starts one. `desktop/src/focus/focus.ts` keeps the session, the check-in settings and her waiting line in `orca.focus`, `orca.check-ins` and `orca.focus-line`, keys only main writes, and what she has said today in `shell.focus.runtime`. The tray, the chip beside the mode control, the `/focus` page and her `start_focus` and `end_focus` tools all go through main, and windows write through `window.orca.focus`. One pure function, `nextCheckIn` in `policy.ts`, decides when she may check in, from the session, the settings, what she has said and the clock alone. Like the reminder scheduler, the focus scheduler aims one timer at that time, checks every minute, and checks again on resume and unlock. Her line carries its own buttons and reaches every window through its key, and while her companion is hidden a notification carries the same buttons. Check-in words are fixed lines with no Claude call, and ORCA keeps no totals or history of sessions. Each turn's note carries one line about a running session, never while context is paused. Details: [ADR 0009](adr/0009-focus-and-check-ins.md).

**Optional extensions.** Two extensions ship as source in `extensions/`, each behind its own switch on the privacy page, off by default, and ORCA never installs or enables either. For level 1, while its switch is on and context is not paused, main runs `appCategoryWatch.js` under `gjs -c` (`desktop/src/context/appCategory.ts`). The watch holds a lease on the GNOME extension's `com.orca.app.AppCategory` service, renews it every 30 seconds, and passes main one word whenever the focused app's category changes. The word goes into each turn's note, and a word that holds for a minute joins the context log. For level 2, while its switch is on, main listens on a Unix socket in `$XDG_RUNTIME_DIR/orca` (`desktop/src/context/vscodeShare.ts`), a folder only the person can open. The VS Code extension sends a selection and its language id, and the text waits in memory above her chat until Send or Discard. Windows read whether each extension is running from `orca.extensions`, a key only main writes, and follow the waiting text through `window.orca.share`. Details: [ADR 0010](adr/0010-optional-extensions.md).

**Keyboard shortcut.** `keybinding.ts` adds one GNOME custom shortcut for `orca --toggle` at a fixed dconf path, only after the `/shortcut` page's confirmation, and removes only that entry. Installed app only.

**Start on login.** Electron's login-item API does nothing on Linux, so `autostart.ts` writes `$XDG_CONFIG_HOME/autostart/com.orca.app.desktop` with `Exec=<exe> --ozone-platform=x11 --hidden`. It is off by default and only available in the packaged app.

**Tests.** Unit tests sit beside the code (`desktop/src/**/*.test.ts`). `npm run e2e:desktop` launches the built app with a temp profile, temp `XDG_CONFIG_HOME` and temp `XDG_DATA_HOME`, and keeps its windows hidden; one test maps the companion for a few seconds to read it with `xprop` and `xwininfo`. `ORCA_E2E_APP=/path/to/orca` runs the same tests against a packaged build; the keyboard shortcut's install and remove run only there, through a fake `gsettings` (`e2e-desktop/fake-gsettings`). `e2e-desktop/chat.spec.ts` chats with her scripted twin (`ORCA_E2E_ASSISTANT=scripted`); `e2e-desktop/extensions.spec.ts` runs the two optional extensions' ORCA side against a fake `gjs` standing in for the app category watch (`e2e-desktop/fake-gjs`, first on the Electron process's `PATH`) and a socket in a temporary folder (`ORCA_E2E_SHARE_DIR`; `ORCA_E2E_APP_HOLD_MS` shortens the hold before a category is logged); `e2e-desktop/focus.spec.ts` shortens a minute in main's focus and check-in timing with `ORCA_E2E_FOCUS_MINUTE_MS`, to 1 second in its first test and 200 ms in the six others that wait for her line, while three tests keep real minutes; every launch drops `ANTHROPIC_*` from the environment and uses `--password-store=basic`, so no test reaches Anthropic or the real keyring. `npm run desktop:ram -- --scenario=tray|companion|companion-expanded|companion-hidden|world|world+companion|closed` measures idle memory. `npm run assistant:stats` prints per-turn timings and token use from a data file.

## Known limits

- No backend. History, your profile, diary, dreams and preferences are per device. The desktop app and the browser keep separate data.
- No authentication. `AppShell` is the place to add an auth boundary.
- Time per module is measured on this device only, and only while a module is visible and you're active.
- The desktop shell targets Linux. Fonts still load from Google, so the first paint waits on that request when offline.
