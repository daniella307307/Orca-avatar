# ORCA: personal world, fashion studio and desktop companion

Status: approved 2026-12-10 (see section 8 for the decisions). Phases 1 and 2 done (see ticked boxes and their notes).

ORCA is extended in three directions:
- the 3D room becomes a pastel fashion atelier with a runway;
- the wardrobe becomes a real try-on system with wearable 3D items;
- the same character becomes a desktop companion on Linux that you can talk to.

Everything that works today stays. Each phase ends with tests, a regression run, an architecture decision record (ADR) in `docs/adr/`, and a written list of limitations.

Every claim below is labelled **measured** (checked on this machine or in this repo), **inferred** (from documentation or experience, not yet proven here) or **unknown** (needs a spike).

---

## 1. Findings

### 1.1 Current project

| Area | What exists today | Evidence |
|---|---|---|
| Stack | Vite 7, React 19, TypeScript 5.9 strict, React Router 7, zustand 5, three 0.180, @react-three/fiber 9, @react-three/drei 10, @pixiv/three-vrm 3 | measured, `package.json` |
| Backend / API | None. A pure client-side app. | measured |
| Authentication | None. | measured |
| Persistence | `localStorage` through `src/platform/storage.ts` (`safeLocalStorage`, `jsonStorage`). Keys: `orca.activity.v1`, `orca.muse.v1`, `orca.me.v1`, `orca.diary.v1`, `orca.dreams.v1`, `orca.notifications.v1` | measured |
| Rendering | One shared WebGL canvas, scissored into `MuseView`s through drei `<View>`. Quality tiers (`low`/`medium`/`high`) with software-renderer detection, a frame cap and reduced-motion support | measured |
| Character | VRoid sample "Victoria Rubin", VRM **0.x**, 8.8 MB. Its licence allows redistribution, modification and commercial use, with no credit required. | measured, embedded VRM meta |
| Rig | 54 VRM humanoid bones, 166 joints per skin, 16 spring-bone groups (hair physics, updated each frame), 12 collider groups | measured |
| Expressions | `a i u e o` (usable for lip sync), `blink`, `blink_l`, `blink_r`, `joy`, `fun`, `sorrow`, `angry` | measured |
| Mesh layout | `Face`, `Hair001`, and a `Body` mesh with 7 primitives: skin ×4, `Onepice_01_CLOTH`, `Shoes_01_CLOTH`, `HairBack`. **The dress and the shoes are separate primitives, so they can be toggled independently. There is no top/bottom split.** | measured |
| Animation | Procedural pose functions on a 17-joint abstract rig (`poses.ts`), retargeted onto VRM bones (`vrm/retarget.ts`). No clip or AnimationMixer layer. | measured |
| Wardrobe today | Recolouring only: skin, hair, outfit and shoes are tinted at runtime. Six bone-mounted accessories are built in code: pendant, hoops, cuffs, handbag, sunglasses, star halo. Outfit, hairstyle and shoe *shapes* are hidden in the UI because the model can't swap them (`CHARACTER.swappable`). | measured |
| Room | `WorldScene.tsx`: 7 components (Constellation, StarField, StarOrb, Lamp, Plant, Vanity, WorldScene) and 3 environments (midnight loft, plum studio, celestial terrace). It reads as sparse and dark. | measured |
| Engine | Pure state machine over 9 states: idle, greeting, exploring, working, reading, interacting, celebrating, notification, thinking. Exhaustive `intentFor` mapping from an `ActivityEvent` union. | measured |
| Tests | 15 unit-test files with 84 tests, plus 9 Playwright e2e tests on system Chrome with SwiftShader | measured |

### 1.2 This machine

| Fact | Value | Consequence |
|---|---|---|
| OS | Ubuntu 26.04.1 LTS, kernel 7.0 | measured |
| Desktop | GNOME Shell 50.1, **Wayland** session | Wayland limits always-on-top and global key grabs (see 3.4) |
| Tray | `ubuntu-appindicators` extension enabled | A tray icon works (inferred) |
| Portals | `org.freedesktop.portal.GlobalShortcuts` v1, `Background`, `Notification`, `Inhibit` all present | Global shortcuts are possible through the portal (inferred; to be proven in the Phase 3 spike) |
| GPU | Intel Lunar Lake, Arc 130V/140V | Real-time shadows and reflections are affordable at the high tier (inferred) |
| CPU / RAM | 8 cores; 14 GiB RAM with about **4 GiB free** at the time of checking | A local LLM (5 GB or more) is not practical. Local speech models (a few hundred MB) are. |
| Audio | PipeWire; built-in digital microphone; speakers | Voice input is available |
| Toolchains | Node 22.22, npm 9, rustc and cargo, WebKitGTK 4.1 2.52.6 | Both Electron and Tauri are buildable |
| Sandbox | `kernel.apparmor_restrict_unprivileged_userns = 1` | Electron's sandbox needs an AppArmor profile (a one-time `sudo` step you run), or `--no-sandbox` in development only |
| Missing | Blender, Ollama | Asset authoring needs Blender (free, native) or VRoid Studio |

### 1.3 Rules carried forward from the original ORCA spec

- No backend changes, no invented endpoints, no fake activity.
- No inferring productivity. ORCA reacts to what you tell it and to events you trigger, never to surveillance. Mood guessing is now allowed, but only from conversation and always shown openly (decision 4 in section 8).
- No exposure of patient or clinical information, and no rewards based on clinical work. This matters for context awareness: window titles can contain names, so ORCA never reads them.
- The web app keeps working on its own (`npm run dev`) for people who fork it from GitHub.

---

## 2. Target architecture

### 2.1 Boundaries

```
┌──────────────────────── Renderer (React, existing src/) ──────────────────────────┐
│  world/        3D environment: atelier, runway, props, camera director            │
│  avatar/       character + animation: VRM, pose layer, clip layer, engine         │
│  wardrobe/     catalog schema, outfit resolver, closet store, try-on UI           │
│  companion/    companion window UI (compact / expanded), chat + voice UI          │
│  modules/      Me, Diary, Dreams, Inbox (unchanged)                               │
│  platform/     Platform interface → web.ts (localStorage) | desktop.ts (IPC)      │
└───────────────▲───────────────────────────────────────────────────────────────────┘
                │ typed IPC (shared/ipc.ts), contextIsolation, no Node in renderer
┌───────────────┴──────────── Electron main (desktop/) ────────────────────────────┐
│  shell/        app lifecycle, windows, tray, shortcuts, autostart, single instance│
│  state/        single writer for shared state; broadcasts changes to windows      │
│  reminders/    scheduler + desktop notifications (works with all windows closed) │
│  assistant/    ConversationEngine, Claude provider, tools, persona, memory        │
│  context/      opt-in context modes and focused-app category                      │
│  storage/      SQLite file in ~/.local/share/orca (conversations, memory, ...)   │
└───────────────▲───────────────────────────────────────────────────────────────────┘
                │ MessagePort (audio frames, transcripts, TTS audio)
┌───────────────┴──── Utility process voice/ (only alive while voice is on) ───────┐
│  VAD → optional wake word → speech-to-text ;  text-to-speech                     │
└───────────────────────────────────────────────────────────────────────────────────┘
```

- **One identity by construction.** The companion is not a second app. It is a second window with its own lean page (`companion.html`), built from the same code. It reads the same stores, uses the same VRM and the same engine. That is why most of your Phase 6 moves into Phase 4.
- **The web build stays.** `src/platform` already isolates storage. It grows into a `Platform` interface (storage, notifications, voice availability, open-window). In a browser every desktop-only capability reports "unavailable", and the UI hides those controls.

### 2.2 Shared state: one writer

Two windows writing the same `localStorage` key lose each other's updates. A full-state write is last-writer-wins. Shared state gets a single owner, the main process:

| State | Owner | How windows see it |
|---|---|---|
| Activity history (append-heavy) | main | Windows send `ActivityEvent`s. Main runs the existing pure `reduceHistory` and broadcasts the new snapshot. |
| Look, closet, profile, diary, dreams | main | Windows write through IPC. Main persists, then broadcasts `changed(key)`, and the other windows rehydrate. |
| Conversation, memory, reminders | main (SQLite) | Windows subscribe. Writes happen only through IPC commands. |
| Engine state (what she is doing) | each window, derived | Every window runs the same pure `step()` over the same broadcast event stream, so they agree. |

In the browser build the adapter is plain `localStorage`, exactly as today.

### 2.3 Wardrobe data model

```ts
type SlotId =
  | 'base' | 'top' | 'bottom' | 'dress' | 'outerwear' | 'legwear' | 'shoes'
  | 'bag' | 'necklace' | 'earrings' | 'bracelet' | 'watch' | 'eyewear' | 'hat'
  | 'hair' | 'makeup-lips' | 'makeup-cheeks' | 'makeup-eyes';

type Category = 'dresses' | 'mini-dresses' | 'evening-gowns' | 'casual' | 'streetwear'
  | 'office' | 'crop-tops' | 'shirts-blouses' | 'jeans-trousers' | 'skirts' | 'shorts'
  | 'jackets-coats' | 'hoodies' | 'matching-sets' | 'sportswear' | 'sleepwear'
  | 'swimwear' | 'traditional' | 'sneakers' | 'boots' | 'heels' | 'flats' | 'bags'
  | 'jewelry' | 'watches' | 'sunglasses' | 'hats' | 'hairstyles' | 'makeup';

type Aesthetic = 'old-money' | 'coquette' | 'streetwear' | 'y2k' | 'minimalist' | 'elegant'
  | 'soft-girl' | 'baddie' | 'casual-chic' | 'corporate-chic' | 'athleisure' | 'romantic';

type BodyRegion = 'chest' | 'belly' | 'hips' | 'upper-arm' | 'forearm'
  | 'thigh' | 'knee' | 'calf' | 'foot';

type ItemAsset =
  | { kind: 'skinned'; url: string; hides: BodyRegion[] }            // garment bound to the VRoid skeleton
  | { kind: 'rigid'; url: string; bone: VRMHumanBoneName; offset: Transform } // jewelry, hats, glasses, bags
  | { kind: 'hair'; url: string }                                    // hair mesh + spring-bone groups
  | { kind: 'face-layer'; texture: string };                         // makeup composited onto the face texture

interface WardrobeItem {
  id: ItemId; name: string; pack: PackId;
  slot: SlotId;
  covers?: SlotId[];                 // a dress covers top + bottom; a jumpsuit covers top + bottom + legwear
  categories: Category[];
  aesthetics: Aesthetic[];
  asset: ItemAsset;
  variants: { id: string; name: string; tint?: string; texture?: string }[];
  licence: { name: string; credit?: string; redistributable: boolean };
  unlock?: AchievementId;
}

type Outfit = Partial<Record<SlotId, { item: ItemId; variant: string }>>;

interface Closet {
  current: Outfit;
  history: Outfit[];          // capped undo stack ("return to previous outfits")
  saved: { id: string; name: string; outfit: Outfit; createdAt: number }[];
  collections: { id: string; name: string; outfitIds: string[] }[];
  favourites: ItemId[];
}
```

- `wear(outfit, item)` and `remove(outfit, slot)` are pure functions. Conflicts are resolved by the `covers` table: putting on a dress clears the top and bottom, and putting on a top clears the dress. These functions get exhaustive unit tests.
- **The base layer is always on.** A modest innerwear layer sits under everything and its slot can't be emptied. Removing items never leaves the avatar bare.
- **Packs make it expandable without code changes.** `public/wardrobe/<pack>/manifest.json` plus `.glb` files. The manifest is parsed at the boundary: invalid entries are skipped with a warning, and the app never crashes. Adding clothing means adding a pack.
- **Private packs.** Many store-bought VRoid items forbid redistribution. They go in `~/.local/share/orca/wardrobe/` (desktop) or `public/wardrobe-local/` (web, gitignored). They work locally and never reach GitHub.

### 2.4 How clothing is actually worn (no fake images)

1. **Skinned garments.** Every VRoid export shares the same skeleton names (`J_Bip_C_Hips`, ...). A garment GLB skinned to that skeleton is loaded, and its `SkinnedMesh` is re-bound to the live avatar's bones by name. It then deforms with every pose and animation. (inferred; proven in PR 2c)
2. **Body hide masks.** To stop the body poking through clothes, the body material gets an alpha mask. It is the union of the `hides` regions of everything worn. VRoid bodies share one UV layout, so the region masks are painted once and reused. (inferred; proven in PR 2c)
3. **Rigid items** (jewelry, watches, glasses, hats, bags) attach to a humanoid bone with an offset. Six of these already work today.
4. **Hair** swaps the hair mesh together with its spring-bone groups, so the new hairstyle still moves.
5. **Makeup** is a set of face-texture layers (lips, blush, eyeshadow, liner) composited on a canvas into the face material's map. VRoid faces share one UV layout.

### 2.5 Asset pipeline (`tools/wardrobe/`)

1. **Author** garments on the same base body, either in VRoid Studio or in Blender with the VRM Add-on for Blender (free, runs on Linux).
2. **Extract.** `node tools/wardrobe/extract.mjs input.vrm --pack <name>` splits primitives by material (`*_CLOTH`, `*_HAIR`) into per-item GLBs. It keeps skin weights, drops unused bones, and writes manifest entries with the licence read from the VRM meta.
3. **Validate.** Every bone must exist in the base skeleton. Triangle and texture budgets are enforced. A licence gate refuses to write non-redistributable items into `public/`.
4. **Optimise.** Textures are downscaled with the existing `tools/optimize-vrm.mjs` logic. Meshes get meshopt compression.
5. **Preview.** A dev-only `/dev/wardrobe` route shows each new item on the avatar in all poses, to catch clipping.

### 2.6 Animation layers

- **Pose layer** (exists): procedural idle, greeting, celebrating and so on, plus expressions.
- **Clip layer** (new): `AnimationMixer` per VRM instance, playing VRMA clips through `@pixiv/three-vrm-animation`, crossfaded over the pose layer.
- **Runway walk.** First version: a procedural catwalk cycle with hip sway and crossing steps, moving the root along the runway path. It needs no licence. If it looks robotic, it gets replaced by a VRMA clip with a compatible licence.
- **New engine states:** `listening` and `talking`, added to the existing exhaustive union so the compiler flags every place that must handle them. `talking` drives the `a i u e o` mouth shapes from the TTS audio level (lip sync).

### 2.7 Conversation engine

- Runs in the Electron main process. The API credential never enters a renderer.
- **Provider:** Claude through the official `@anthropic-ai/sdk`, model `claude-opus-5-5`.
  - Streaming, so the first sentence can be spoken while the rest is still generating.
  - `output_config.effort: "low"` for conversational turns, raised for "explain this error" style requests.
  - Server-side refusal fallbacks (`fallbacks: "default"`, beta header `server-side-fallback-2026-07-01`) are on by default.
  - The model is configurable in settings.
- **Prompt caching.** The persona and tool definitions form a frozen prefix with `cache_control`. Per-turn context (time, your profile, the current mode) goes after it as mid-conversation system messages. Cache hits are verified through `usage.cache_read_input_tokens`.
- **Cost estimate** (inferred): about $0.01 per spoken turn with a warm cache. Roughly a 3K-token cached prefix, 2K tokens of history and about 150 output tokens at $4 / $20 per million tokens, plus thinking tokens. To be measured in Phase 5.
- **Loop.** A local Messages API tool loop rather than Anthropic Managed Agents. Managed Agents would host the loop and a container in Anthropic's cloud and keep session history there until deleted. Your requirement that history and memory stay local and under your control points to the local loop. Every tool here only touches local data, so a hosted sandbox adds nothing.
- **Tools** (strict JSON schemas, executed in main, each mapped onto an existing store):
  - reminders: `add_reminder`, `list_reminders`
  - dreams: `add_dream`, `complete_dream`
  - modes: `set_mode`
  - focus: `start_focus`, `end_focus`
  - wardrobe: `try_item`, `wear_saved_outfit` (built; they edit the closet from main, [ADR 0012](../adr/0012-wardrobe-tools.md))
  - navigation: `open_world`
  - memory: `remember`, `forget`
- **Persona.** A versioned file, `desktop/assistant/persona.md`: warm, intelligent, playful, supportive, slightly witty. It never claims feelings it doesn't have and never diagnoses. It may guess your mood from what you say and checks the guess with you (decision 4), but never infers it from monitored activity.
- **Memory.** Saved only through `remember`. Each save shows a visible "Remembered: … [Undo]" chip. A Memory page lists everything for viewing, editing and deleting, and has "pause memory" and "forget everything". Conversation history has a retention setting.

### 2.8 Voice

All speech processing is **local**. Only text goes to the model.

| Step | Technology | Notes |
|---|---|---|
| Capture | `getUserMedia` in the companion renderer, with echo cancellation and noise suppression, through an AudioWorklet producing 16 kHz PCM | Device picker and level meter in settings |
| Voice activity | Silero VAD via `sherpa-onnx-node` | Detects the end of speech; enables interruption |
| Wake word (optional) | sherpa-onnx keyword spotter with "hey orca" as an open-vocabulary keyword (no training) | Off by default. Accuracy unknown, measured in Phase 5. |
| Push-to-talk | GlobalShortcuts portal press/release, with click-to-talk in the companion as fallback | |
| Speech to text | sherpa-onnx with Moonshine or Whisper, picked by measured latency and accuracy on this CPU | Models downloaded on first use, with your consent and the size shown |
| Text to speech | Kokoro-82M (Apache-2.0) via sherpa-onnx, one fixed voice as ORCA's voice | Rate and voice in settings |
| Interruption | VAD stays live while ORCA speaks. Speech stops playback and aborts the model stream (`AbortController`). | |
| Playback | In the renderer, so the avatar lip-syncs from the same audio (`AnalyserNode`) | |

Latency to first audio is estimated at 2–3.5 s (inferred), measured in Phase 5.

---

## 3. Key decisions

### 3.1 Electron, not Tauri (recommended)

| Criterion | Electron | Tauri 2 |
|---|---|---|
| Engine | Chromium, the same engine the app is tested on. WebGL2 through ANGLE. | WebKitGTK 2.52, with weaker WebGL performance and compatibility on Linux and no WebGPU. A risk to the VRM rendering, which is the core of ORCA. (inferred) |
| Language | TypeScript end to end, matching the repo and forkers | Rust backend, a second language for contributors |
| Global shortcuts on Wayland | GlobalShortcuts portal support (to be proven) | Global-shortcut plugin relies on X11 grabs (inferred) |
| Microphone | `getUserMedia` with WebRTC echo cancellation, well trodden | Works, but needs custom permission plumbing (inferred) |
| Footprint | About 100 MB on disk, about 200–300 MB RAM (inferred) | About 10 MB, lower RAM |
| Native speech | `sherpa-onnx-node` in a utility process | Rust crates, arguably cleaner |
| e2e testing | Playwright drives Electron directly | WebDriver, more setup |

Electron wins because the 3D character is the product and must render the same as it does today. Its memory cost is contained:
- the full window is destroyed when closed;
- the companion renders small, at the low tier, on demand;
- the voice process exits when voice is off.

### 3.2 Wayland strategy (spike in Phase 3)

GNOME on Wayland gives apps no way to keep a window above others, and X11 key grabs don't work across Wayland apps. Phase 3 tests three options on this machine and records the result in an ADR:
- **A.** Native Wayland, with the GlobalShortcuts portal for the hotkey. The companion can't force always-on-top.
- **B.** XWayland (`--ozone-platform=x11`) with `setAlwaysOnTop`. Global hotkeys then only fire while ORCA is focused.
- **C.** Either of the above, plus an `orca --toggle` command bound to a GNOME custom shortcut. This works on every desktop. Creating the shortcut changes a GNOME setting, so ORCA asks before doing it.

If none gives a reliable floating companion, a small auditable GNOME Shell extension (`make_above()` on the ORCA window) is the fallback. You would install it yourself.

### 3.3 Context awareness: three levels, all opt-in

| Level | What ORCA knows | How | Default |
|---|---|---|---|
| 0. Modes | What you tell it: Coding, Studying, Working or Relaxing | Tray, companion or voice | On |
| 1. App category | The focused app's category (code, terminal, browser, documents), from the app id only | A ~60-line GNOME Shell extension exposing the focused app id over D-Bus, installed by you | Off |
| 2. Explicit content | Only what you hand it: pasted text, or a "send selection to ORCA" command in a VS Code extension | Per request | n/a |

ORCA never reads window titles, keystrokes, the clipboard or screenshots. A privacy panel shows the last 20 context events, with pause and disable controls. The app category never leaves the machine unless you are talking to ORCA, and then only as a word such as "coding".

"Encourage me when I'm struggling" triggers on what you say ("I'm stuck"), on a mood ORCA guesses from the conversation and checks with you, or on a focus session *you* started running long. It never triggers on monitored activity. Check-ins are rate-limited: at most 2 a day by default, with quiet hours and snooze.

### 3.4 Desktop integration details

- **Single instance.** A second launch, or `orca --toggle`, toggles the companion.
- **Tray menu:** Show companion, Open world, Start/stop listening, Pause awareness, Settings, Quit.
- **Startup on login.** Writes or removes `~/.config/autostart/orca.desktop` (the XDG autostart spec). Electron's `setLoginItemSettings` does not support Linux.
- **Background.** Closing the world window destroys it. The main process stays alive in the tray, running reminders.
- **Notifications.** Electron `Notification` goes to the freedesktop notification service. Reminders are persisted, and re-checked after suspend and resume.
- **Security.**
  - `contextIsolation` and `sandbox` on, `nodeIntegration` off.
  - The preload script exposes a typed `window.orca` and nothing else.
  - A custom `app://` protocol and a strict CSP.
  - The permission handler grants only audio capture (while voice is on) and notifications.
  - The API key is stored in the OS keyring through `safeStorage` (libsecret), never in `localStorage`.
  - No root, no input monitoring, no screen capture.
- **Packaging.** `electron-builder` produces a `.deb` (primary on Ubuntu, ships the AppArmor profile) and an AppImage (secondary).

---

## 4. Phases

Each phase lists its pull requests in landing order. Every PR records what it depends on, the files it touches, the change, what you see, and its verification:
- **unit:** vitest;
- **live:** Playwright on the real surface, with a concrete scenario and pass condition;
- **perf:** a frame-time probe (`scripts/perf.mjs`, added in 1a, since none is committed today), compared against a baseline measured on `main` first.

Interaction changes wait for your review.

### Phase 1: Pastel atelier and runway

Dependencies: none new. drei 10 already ships `CameraControls`, `MeshReflectorMaterial`, `ContactShadows` and `Lightformer`.

- [x] **1a. Palette and environment registry.** Files: `world/palettes.ts`, `WorldScene.tsx`, `catalog.ts`. A typed palette table (pastel pink, lavender, baby blue, cream, peach, lilac, white) and a new default environment, `pastel-atelier`. The three existing environments stay selectable. Live: the world renders in pastels, and switching back to Plum studio still works. Done: `palettes.ts`, `ENVIRONMENT_SCENES`, and a v0 to v1 preference migration. Notes: the environment names changed (Pastel atelier, Moonlit lavender loft, Lilac studio, Pastel twilight terrace).
- [x] **1b. Room zones and props.** Runway, wardrobe wall, vanity with mirror, full-length mirrors, shoe and bag shelves, lounge corner (sofa, rug, plants, fairy lights), and a window with sky. Done, all procedural; no CC0 assets were needed, so `CREDITS.md` is unchanged.
  - Props are built procedurally where simple, otherwise from **CC0** GLB furniture (Kenney / Quaternius / Poly Haven) recoloured from the palette.
  - Each asset is listed in `public/models/CREDITS.md`.
  - Live: screenshots of each zone. Perf: frame time at each tier is within the budget set in 1c.
- [x] **1c. Lighting, shadows, reflections by tier.** Done. Measured on the Intel GPU (Vulkan): high is about 2.1 to 2.4x the baseline frame time (3.1 ms to 7.3 ms mean), slightly over the 2x budget because the reflection passes resubmit the toon avatar; medium is about 1.7x (3.7 ms to 6.4 ms). Both stay above 130 fps on this GPU.
  - High: soft shadow-casting key lights, contact shadows, a reflective runway floor and true mirror reflections.
  - Medium: contact shadows and a cheaper floor.
  - Low (and SwiftShader e2e): no dynamic shadows or reflections.
  - Perf: baseline first, then a target of 50 fps or more at high tier at 1280×800 on this GPU.
- [x] **1d. Camera director.** Presets for front, ¾, side, back, face close-up and shoes, plus runway follow. Smooth transitions, orbit and zoom with limits, and keyboard access. Live: each preset button moves the camera, and orbit and zoom stay in range. Done: presets, limits, keyboard (arrow keys, plus and minus on the focused stage) and on-screen buttons.
- [x] **1e. Runway mode.** Procedural catwalk walk with root motion along the runway, pose at the end, turn, walk back. Fashion-show lighting cue. "Next look" changes the outfit at the end of the runway with a crossfade. Respects reduced motion (cuts instead of walking). Unit: the walk cycle stays bounded. Live: runway mode completes a loop. Done except "Next look": the outfit crossfade waits for the Phase 2 wardrobe. The lighting cue brightens the spot beams during a show (medium and high tiers).
- [x] **1f. In-world UI restyle.** Mirror, wardrobe and timeline panels move to the pastel tokens, with the same accessibility checks (contrast, focus, 360 px). Live: the existing e2e suite passes. Done: panels, tabs, chips and the stage use the pastel tokens; e2e covers the 360 px check.

### Phase 2: Wardrobe and real try-on

Dependencies: `@gltf-transform/core` and extensions (MIT, dev only, pipeline), and `@pixiv/three-vrm-animation` (MIT, clip layer).

- [x] **2a. Wardrobe model.** `src/wardrobe/{types,resolver,closet}.ts`. Unit: every slot-conflict rule, undo history cap, saved outfits, collections, and favourites persist and migrate from `orca.muse.v1`. Done: preferences v2 sets the old look's clothing aside as `legacyOutfit`; the closet adopts it once, saves, then clears it ([ADR 0003](../adr/0003-closet-and-try-on.md)).
- [x] **2b. Item files and parsing.** Bad entries are skipped and good ones load. Unit: malformed items. Done: items are JSON files read by `parseItem` (`src/wardrobe/parse.ts`); `private.test.ts` checks every file in `wardrobe-private/` and passes with none.
- [x] **2c. Skinned garments and body masks.** Done differently from the spike plan: the full body does exist under the stand-in's dress, so garments are **generated at runtime from the body** (offset shells that copy its skin weights, procedural skirts, outerwear, shoes, bone-mounted rigid items) and the skin under them is hidden by region ([ADR 0002](../adr/0002-wardrobe-rendering.md)). Layering keeps inner cloth under outer cloth; a geometric guard test covers the 12 styled looks and a tops × outerwear matrix.
- [x] **2d. Try-on UI.** Categories, aesthetic filters, search, favourites, click to wear, remove one piece, undo and redo, saved outfits, collections, compare (two `MuseView`s with their own `outfit`), and runway "next look". e2e covers each scenario with built-in items only.
- [x] **2e. Asset pipeline.** Replaced by decision 3: designs are recipe JSON in the gitignored `wardrobe-private/`, generated in the browser. Nothing is extracted from third-party models, so no licence gate is needed for clothing; `public/` still holds only the stand-in.
- [x] **2f. Makeup layers.** Lips, blush, eyeshadow, liner, each with colour variants, painted onto a copy of the face texture. Lips and blush read clearly; eyelid colour is faint because her expressions squint.
- [ ] **2g. Hair swap with spring bones.** Not done: the stand-in has one hair mesh. Hair accessories (buns, bows, clips, scrunchies, headbands) ship instead.
- [x] **2h. First items.** Built-in: the stand-in's dress, shoes and hair with colourways, the six accessories, and the base layer. Private (AI-designed, not in git): 228 items across all 29 categories and 12 aesthetics, 2–5 colourways each; `node scripts/wardrobe-coverage.mjs` prints the category × aesthetic counts.

**Phase 2 limits.** No cloth physics: wide strides can clip skirts. Shoes follow the stand-in's platform-heel feet, so heel styles look alike. The tailored blazer takes ~34 ms to generate the first time (cached after). Skirts under a jacket pinch slightly at the jacket hem, and the layer guard shows a midi skirt can touch a blazer whose hem sits in a narrow band around hip level 3.15 (no catalog item does today).

### Phase 3: Desktop architecture spike and shell

Dependencies: `electron` (MIT) and `electron-builder` (MIT, dev).

- [x] **3a. Spike.** Run the existing app in Electron on this machine. Test Wayland options A/B/C, tray, notification, GlobalShortcuts portal, `node:sqlite` availability in Electron's Node, AppArmor and sandbox behaviour, and idle RAM. Output: `docs/adr/0001-desktop-shell.md` with the measured results.
- [x] **3b. Shell.** `desktop/` main and preload, `app://` protocol, single instance, tray, world window, autostart toggle, `.deb` build. The `Platform` interface lands in `src/platform/`. Live: Playwright `_electron` launches the app and the world renders. The web build and its e2e still pass unchanged.

**Phase 3 limits.** The window is Linux and X11 (XWayland) only. The `.deb` is built and inspected but not installed, so the AppArmor postinst and the sandbox in an installed app are unproven here. Six manual checks from the ADR are still open (tray visibility, notification click, always-on-top, drag, the global shortcut, the portal dialog). Start on login works only in the packaged app. Fonts still load from Google. Hidden test windows render and load the avatar but run at a throttled frame rate, so frame time is not tested live.

### Phase 4: Floating companion and shared state (includes most of your Phase 6)

- [x] **4a. Single-writer state.** `desktop/state/`, `src/platform/desktop.ts`. Activity history becomes event-sourced in main, and stores write through IPC. Live: change the outfit in the world window and the companion shows it within one frame of the broadcast. Done: SQLite `kv` table in main, a synchronous copy in each window, one activity stream. Broadcast to store applied: median 1.4 to 2.0 ms, max 4.9 ms over three runs of 12 changes ([ADR 0004](../adr/0004-shared-state.md)).
- [x] **4b. Companion window.** Frameless, transparent, compact (avatar plus bubble) or expanded (chat). Draggable, remembers its position, uses the Wayland strategy chosen in 3a. Live: `orca --toggle` shows and hides it, and it stays visible over another app (manual check on GNOME, because no automated tool sees other apps' windows). Done: compact mode only; the expanded chat comes with Phase 5. `xprop` shows `ABOVE`, `STICKY`, `SKIP_TASKBAR` and `SKIP_PAGER`, and `xwininfo` a 32-bit visual. Idle RAM: 444 MiB alone (401 once settled), 782 MiB with the world. Staying visible over another app is still a manual check.
- [x] **4c. Global shortcut, reminders and notifications.** Reminders fire with every window closed. Live: create a reminder for one minute ahead, close all windows, and the notification appears. Done: reminders live in main (schema 2, one timer to the soonest plus a one-minute check, re-checked on resume and unlock) and fire from the tray alone. A reminder made in the inbox survives a restart into a session with no window and fires on time; dbus-monitor sees app name `ORCA` and `desktop-entry` `com.orca.app`, with Snooze 10 min and Done buttons. The inbox gets the entry and she says her reminder line when the world reopens. One missed while ORCA was closed fires once at the next start, titled late. The summon shortcut is option C: an opt-in GNOME custom shortcut for `orca --toggle`, written with `gsettings` only after a confirmation page, installed app only ([ADR 0004](../adr/0004-shared-state.md#phase-4c-reminders-notifications-and-the-summon-shortcut)).

**Phase 4 limits.** Two windows that change the same store within a few milliseconds keep only main's last write; different stores never clash. The desktop app starts with empty data and does not read the browser's `localStorage`. Every transparent pixel of the companion still takes clicks, because Linux has no click-through for it. Staying on top over another app, dragging through the window manager and a real mouse click on her are manual checks. Once shown, she holds about 190 MiB until quit, even while hidden, because hiding keeps her window. Reminders: a real click on the notification or its buttons reaching ORCA is still manual check 2 of ADR 0001 (the handlers are tested by sending the events Electron would); snooze is a fixed 10 minutes; the time picker has minute precision; a reminder is an instant, so it keeps its moment across a time-zone change. The inbox entry main writes can lose to a window that rewrites the inbox in the same few milliseconds. A window that could not read the stored data when it opened starts empty and saves nothing until it is reopened, so it cannot overwrite that data. A write the database does not take (another process holding its lock for more than 5 s, a full disk) is not kept: the window goes back to main's value. `npm run desktop` and the installed app are one instance over one data file. A reminder's held line plays in the first window on screen, including a hidden companion when she is shown again. The keyboard shortcut works only in the installed app on GNOME, does not check for clashes with other shortcuts, and pressing it on a real desktop is a manual check; tests never touch the real GNOME settings. A GNOME shortcut list holding an escape ORCA does not read (a path with a control or unprintable character) is never written, so the shortcut cannot be set up beside such an entry.

### Phase 5: Voice and conversation

Dependencies: `@anthropic-ai/sdk` (Apache-2.0; 1.20.0, pinned) and `sherpa-onnx-node` (Apache-2.0, prebuilt native). Models are downloaded on first use only after you approve each download, with its size shown. Sizes are approximate, to be confirmed:

| Model | Purpose | Approx. size |
|---|---|---|
| Silero VAD | voice activity | ~2 MB |
| Keyword spotter | wake word | ~15 MB |
| Moonshine or Whisper (small/base) | speech to text | ~100–500 MB |
| Kokoro | text to speech | ~100–330 MB |

- [x] **5a. ConversationEngine with the Claude provider.** Text chat in the companion, streaming, persona, prompt caching, and local history in SQLite. Unit: the tool loop with a fake provider. Live: a three-turn chat persists across a restart. Perf: time to first token and cache-hit rate logged. Done ([ADR 0005](../adr/0005-conversation-engine.md)): an Electron-free engine in main with append-only history (schema 3), persona v2, five strict tools (`add_reminder`, `list_reminders`, `open_world`, `add_dream`, `complete_dream`), credentials from the environment, a keyring-encrypted key or `ant auth login`, a choice of three models, and the companion's expanded chat. Unit tests run the loop with a scripted provider: plain and tool turns, invalid tool input, refusal, `max_tokens`, `pause_turn`, Stop, a reopened database, and byte-identical prefixes across turns. The live e2e chats three turns with the scripted twin (one sets a reminder the Inbox lists), restarts, starts a new chat and deletes all. Time to first text, total time and token use are stored per turn and printed by `npm run assistant:stats`. Real-API numbers (time to first token, cache hit rate, cost per turn) wait for `npm run assistant:smoke` on a machine with credentials.
- [x] **5b. Voice process.** VAD, speech to text and text to speech, plus push-to-talk. Measure the latency of each stage on this CPU before choosing models. Done on a scripted engine, with the real models pending your approval to download ([ADR 0006](../adr/0006-voice.md)): a speech process (an Electron utility process, off until voice is turned on) that main drives through a state machine over nine phases; the microphone button in the companion, in the chat and in the tray, with the mic open only while she listens; speech to text with Silero VAD and Moonshine, her voice with Kokoro (all three provisional until measured), both through sherpa-onnx behind one engine interface; her reply spoken sentence by sentence while it streams, a spoken turn asking Claude for a short plain reply in its context note; a model store that downloads only on a button press with each size shown, checks every SHA-256 and unpacks atomically; a microphone gate that grants audio to her window alone while voice is on; and `npm run voice:bench` to measure latency, memory and word error rate once models are on disk. The e2e runs the whole path with Chromium's fake microphone, the scripted engine and the scripted assistant. Real latency, word error rate and the choice of models are still open.
- [x] **5c. Interruption, wake word and voice settings.** Done on the scripted engine, with no keyword model downloaded ([ADR 0011](../adr/0011-interruption-wake-word-and-voice-settings.md)). Two opt-in switches, both off by default. Interrupting her: while she speaks, her page keeps the microphone open and the speech process runs only voice-activity detection on it; about two thirds of a second of speech (unmeasured) after a 0.6 s grace stops her voice and her turn and she listens, starting from the last 0.8 s of what she heard, kept in the process's memory only until then. The wake word: a sherpa-onnx keyword spotter with "hey orca" as an open-vocabulary keyword, a separate catalogue entry and a separate Download button, open only while the switch is on, voice is on, the model is installed, nothing pauses it, her window is shown and she is ready. The microphone's use (`none`, `utterance`, `interrupt`, `wake-word`, `test`) is one pure function of the machine, carried in the status, and her page opens the microphone exactly when it is not `none`; the watch effect is added in one place, so the open microphone cannot disagree with the process. Whenever the microphone is open for something she was not asked to listen to, an amber banner says so on her (compact and expanded), in the tray tooltip and menu, on the voice page and on the privacy page, and the tray, the voice page and the privacy page can pause or turn it off; Pause context pauses the wake word too. Voice settings: an input device picker (remembered, falling back to the default when the device is missing) and a Test microphone control with a level meter, both relayed through main as ids, labels and a number, with the microphone gate unchanged. The keyword model's SHA-256 comes from its release's `checksum.txt`, so its entry is selectable and downloads from its own button; it has never been downloaded or run.

**Phase 5a limits.** No real request has been made yet: the smoke script is written and type-checked but not run, so time to first token, the cache hit rate and the cost per turn are unmeasured, and so is how the persona reads in practice. The scripted twin in the e2e is not Claude. There is no compaction: a conversation that outgrows the context window says so and needs New chat; the 6-hour idle gap keeps most conversations short. Stop keeps what was shown as text only, without the reply's thinking. Problems are worded in the chat but not retried for you. The model setting offers three models, checked against the claude-api skill's tables rather than by a real request. With `drop_block` set, a history edit would cost reasoning silently except for a log line; the smoke script sends `error` to catch one. Her thinking pose shows only after a one-shot performance (a greeting, a notice) ends. Focusing the expanded window for typing relies on the click; whether Mutter gives keyboard focus to a toolbar-type window on a real desktop is a manual check. A key can be stored only with a real keyring; `--password-store=basic` and keyring-less sessions refuse it by design. Main's bundle grew by about 1.4 MB with the SDK (98 KB without it, 1.47 MB with it). Idle RAM was measured under heavy memory pressure (swap full), so compact against expanded is only roughly known: the totals overlapped (306 to 394 MiB compact, 305 to 465 MiB expanded), and her renderer was about 15 MiB larger expanded.

**Phase 5c limits.** ORCA has not downloaded or run a keyword spotter, so the wake word's accuracy is unmeasured: how often it hears "Hey Orca", how often it hears it when it was not said, its CPU cost while the microphone is open, and whether the guessed token split for "hey orca" (`▁HE Y ▁OR CA`) is what the model's tokens file holds. The file names inside the keyword archive are taken from upstream's examples, and its threshold (0.25) and score (1.0) from its defaults. The release (`kws-models` of `k2-fsa/sherpa-onnx`) publishes no digest in its API metadata; the entry's SHA-256 is the one its `checksum.txt` lists, read with the person's approval, so the entry is selectable. ORCA has not downloaded or run the model itself, so the archive's file names and the token split are checked only the first time it is used: a wrong file name fails the download as `unpack` after the 15.7 MB arrive, and a missing piece fails the wake word with a line naming it. The interruption numbers (13 frames after Silero's own onset, about two thirds of a second of speech; a 20-frame, about 0.6 s grace; a 24-frame, about 0.8 s ring) are guesses, and how well echo cancellation keeps her own voice from tripping it is unmeasured on any real speaker, microphone or room. The ring may hold a trace of her voice, which goes to the recogniser with the carried words. The e2e uses Chromium's fake microphone and a scripted spotter that "hears" a run of loud frames, so it proves the plumbing (the switches, the open microphone, the indicator, pause, the carry and the cancel), not recognition. The device list is only known after her page has opened a microphone, because Chromium withholds device labels until a stream is open, so the picker fills in the first time she listens or the person presses Test microphone. Test microphone and the wake word need her window shown. Pause for the wake word lasts until it is resumed, across restarts, like its switch; if a pause, a resume or a switch cannot be saved, it still applies, until ORCA quits, and the voice page, the privacy page and the tray say so. During a page reload the tray can say the microphone is open for about a second before the new page opens it. Whether the system's microphone indicator shows the same for a wake-word stream as for a listening stream is expected and unchecked.

**Phase 5b limits.** No real speech model has been downloaded or run, so everything about them is unmeasured: load time, memory, real-time factor, word error rate, time to first audio, the quality and loudness of her voice, and how Silero behaves with echo cancellation on a real microphone in a real room. The three defaults (Silero VAD, Moonshine tiny, Kokoro) are guesses from file sizes and upstream notes, marked provisional in the catalogue; `npm run voice:bench -- --models <dir>` is written, type-checked and dry-run against the scripted engine but has never run on a model. The file names inside each archive, Kokoro's speaker number and the 0.7 s pause that ends an utterance are taken from upstream's examples and unheard. The e2e's speech is a tone and its words are a script: it proves the plumbing (microphone to words to chat to sound), not recognition or synthesis. Approval is one button for the three models together, each size shown first, not one prompt per model. A reply is made and played a sentence at a time, so a sentence that fails to speak is skipped and the reply goes on. Her page decides nothing about listening or speaking, so a companion page that reloads, crashes, closes or is hidden mid-reply loses the audio it held: she falls silent, voice is ready again, and the reply finishes as text. Escape cancels or stops her only when her window has the keyboard focus, and she is shown without focus until you click her. Starting to listen from the tray while she is hidden shows her first, and a cold window can take part of the eight seconds before the microphone opens. Barge-in, the wake word, the input-device picker and the level meter came with 5c, and lip sync and the listening pose with 6a. The microphone is not opened by the web build, which has no voice. Voice on or off is remembered across restarts, so it starts the speech process at launch if it was left on.

### Phase 6: Character presence

- [x] **6a. Listening and talking states, and lip sync from TTS audio.** Thinking while the model works, celebrating on completed dreams. `listening` and `talking` are avatar states driven by a `conversation` input to the machine, derived in every window from voice status and chat events. Her mouth follows the playback analyser in the companion. See ADR 0007.
- [x] **6b. Conversation shown in both windows.** "Show me my room" opens the world. The world's `/muse` page has a Chat tab (desktop only) with the same panel and voice controls. The e2e covers "Show me my room" opening the world on `/muse`.

**Phase 6 limits.** The mouth is a coarse lip sync: loudness picks how open it is and the spectral centroid picks among five vowels, so it follows rhythm and rough shape, not phonemes. It was checked with synthetic buffers and the scripted engine's 440 Hz tone, never with Kokoro's real voice, and the compact companion is too small for the mouth to read in a screenshot. In the world window, which plays no audio, the mouth is a procedural flutter while she talks and does not follow her words. Under reduced motion her mouth holds a steady, slightly open shape while she talks, in every window, so in the companion it does not follow her voice either. `saying` turns true when the first sentence is sent to the speech engine, not when audio is heard, so with a slow real model she can look like she is talking a moment before sound starts, while the mouth stays closed until it does. A one-shot performance (a greeting, a dream celebration) still plays over her talking and then hands back. Poses were judged by the joint-range tests and a few screenshots, not by an animator. The conversation modes time out (2 minutes listening, 10 minutes thinking or talking) only as a guard against a lost signal. Chat from the world needs the companion window to capture, so a listen started there shows her first. The compact companion has no message box, so a spoken message she could not keep is lost when the listening started there. She says the problem aloud. The chat input is excluded from the editing signal by an attribute, so any other text field she might gain would need the same mark. Muse's twin in the web build has no conversation states, since the web build has no voice or chat.

### Phase 7: Context, memory, reminders, focus

- [x] **7a. Modes (level 0) and the privacy panel.** Done on the scripted assistant ([ADR 0008](../adr/0008-context-and-memory.md)): a mode (Coding, Studying, Working, Relaxing, or none) that main holds and publishes as `orca.mode`, set from the tray, from a control in the expanded chat, from the privacy panel, or by telling her (`set_mode`), with one short line from her in every window and one line in the per-turn note (the frozen prefix is unchanged). The last 20 context events are a main-owned key. The privacy panel is a desktop-only page in the world window: what stays here, what goes to Claude, what ORCA never reads; the Modes switch (on by default); level 1 shown as unavailable; level 2 described; Pause context (1 hour, until tomorrow morning, until resumed, shown in the tray); the event list with Clear; and the activity timeline, off until you turn it on, with pause. The e2e sets a mode from the tray and finds it in the companion, the world, the log and her next note.
- [x] **7b. Memory page.** View, edit, delete, pause, forget all. Done on the scripted assistant (ADR 0008): schema 4 `memories`, her strict `remember` and `forget` tools (200 characters, 200 memories, health details and secrets refused with the reason), a "Remembered: …" chat line with Undo in every window, the Memory page (by kind, edit, delete, Pause memory, "Let her guess my mood", Forget everything behind a confirmation, which can also delete every conversation), and a note that lists the memories in a conversation's first note and again after an Undo, the end of a memory pause, a change to the mood switch or an app restart; editing or deleting one, pausing memory (also when ORCA pauses it at start because it cannot read the settings) or Forget everything ends the conversation, and asking her to forget one closes it after her reply. Every ending is stored on the conversation and at most one is open, so no later message sends what was taken back, even with the clock set back, except as the limits below say. The e2e remembers, undoes, edits, asks her to forget, deletes, forgets everything, restarts, and pauses memory.
- [x] **7c. Focus sessions and gentle check-ins.** Rate-limited, quiet hours, snooze. Done on the scripted assistant ([ADR 0009](../adr/0009-focus-and-check-ins.md)): a session you start from the tray, a chip beside the mode control, the `/focus` page or her strict `start_focus` and `end_focus` tools, held by main as `orca.focus`; her line at the planned end (Keep going, Take a break) and, when a session runs long, at most 1 to 3 a day (default 2) gentle check-ins with quiet hours (default 22:00 to 08:00), No more today on her line and a snooze on the page, from one pure policy and a scheduler built like the reminders'; a desktop notification with the same buttons when her companion is not shown; one line in her note while a session runs. Nothing reads activity. ORCA keeps no totals, streaks or history of sessions. The context log shows starts and ends until it is cleared, and a conversation keeps her notes until it is deleted. The e2e tests that wait for one of her lines shorten main's minute with a test hook, to 200 ms, or to 1 second where the steps before a planned end need the time. The others run on real minutes.
- [x] **7d. Optional GNOME extension for app category (level 1).** Shipped as source for you to review and install. Done: `extensions/gnome-shell/orca-app-category@orca.app` (one word on the session bus, from the app id and desktop categories only), ORCA's `gjs` watch, the note line, a log entry after a minute, and a switch that starts off. See ADR 0010.
- [x] **7e. Optional VS Code "send selection to ORCA" extension (level 2).** Done: `extensions/vscode` (one command, selection and language id only), a private Unix socket in main while its switch is on, and a waiting attachment in the chat with Send and Discard. Nothing goes to Claude, or to OpenRouter if chosen, until Send. See ADR 0010.


**Phase 7c limits.** No real Claude request has been made, so whether she offers a session at the right moment, stays short while one runs and treats "I'm stuck" as a conversation is unobserved; the e2e uses fixed phrases. Check-in times were checked against the policy in unit tests, including 23 and 25 hour days in Europe/Berlin and a check-in that is overdue when quiet hours hold (after sleep, a lifted snooze, a raised limit, check-ins turned on, a late start), and in the e2e only with a shortened minute (`ORCA_E2E_FOCUS_MINUTE_MS`), so a real 60 or 90 minute wait has not been watched; under that hook the chip and page, which count real minutes, read "1 min left". Quiet hours and the daily limit were tested against the real clock, and the limit's midnight reset only in unit tests. In the compact companion her line sits low, over her dress and above her buttons. The e2e checks that a check-in, the tallest card, stays inside the window and below its top third, where her face is. While voice is busy, its Cancel button sits over the card's corner. A line is dropped on restart. The check-in count is kept in main's data file as the local day and a number. About past sessions ORCA also keeps the context log's starts and ends, until it is cleared, and her notes in a conversation, until it is deleted. The desktop notification was checked through Electron's `Notification` objects, not on a real notification service. The chip, the line and the page were checked by e2e and in screenshots only, not in a real desktop session and not with a screen reader.

**Phase 7d–7e limits.** The GNOME extension has never run inside a real GNOME Shell (no nested shell was started, and it was never installed or enabled here); its bus code runs under plain `gjs` on a private bus in the tests, with ORCA's real watch against it, its mapping in unit tests, and ORCA's side in the e2e against a fake `gjs`. ORCA's watch has never run against a real GNOME Shell. So the focus tracking (`Shell.WindowTracker`, desktop-file categories) and how real apps map to words are unobserved, and so is whether it loads on GNOME Shell 50. The VS Code extension has never run inside VS Code (not installed here): its command was tested against a stand-in for VS Code's API and ORCA's real socket server, and the install steps in its README (`Developer: Install Extension from Location...`, `--extensionDevelopmentPath`) were not tried, and neither were its `application`-scoped setting, `extensionKind: ["ui"]` in a remote window, the socket folder a snapped VS Code finds, or the Flatpak override its README gives. `Start` is a 90 second lease per caller, which ORCA's watch renews every 30 seconds and ends with `Stop`, also when ORCA is killed (measured with SIGKILL on a private bus); only a watch that is itself killed leaves the extension running until its lease runs out. While the extension is enabled, any program the person runs outside a sandbox can call `Start` and get the word, whether or not ORCA is running; `Changed` goes only to lease holders, so subscribing alone gets nothing, though a bus monitor such as `dbus-monitor`, which any of the person's programs can run, sees the word as it sees every message. That Flatpak and Snap apps cannot reach it was not tried here. A category already in a chat's notes goes with that chat's later messages after the switch goes off or context pauses, until a new chat, as a mode does. A category that is `none` is never logged. The app-category word may read "other" for apps with no desktop file, and "documents" includes plain text editors, which is a guess. A share waits only in memory, so a restart drops it; text over 20,000 characters is refused, not trimmed. No real Claude request has been made, so how she treats shared text and the category line is unobserved. The privacy cards and the attachment were checked by e2e and in screenshots only, and level 1's e2e uses a fake `gjs` that follows a state file.

**Phase 7a–7b limits.** No real Claude request has been made, so how well she follows the memory and mode rules in the persona is unobserved; the e2e uses a script that calls the tools on fixed phrases. The refusal of health details and secrets is a word and shape check (a backstop, wide on purpose): it will refuse some harmless lines ("allergic" in any sense, a 32-character token-like word) and it cannot catch a secret or a diagnosis written in unusual words, so the persona's rule is the first line. A memory taken back stays in the stored conversations that saved or listed it until they are deleted. Except after Undo, which keeps the chat going with it, no later message sends it again; when she is asked to forget one, the requests that finish her reply still carry the old notes. If a close cannot be stored, as on a full disk, no message is sent until it is stored. ORCA keeps that close only in memory, so after a restart the next message may continue the chat and send what was taken back again. If retention deletes the open chat while an older closed one survives, which takes the clock set back by most of the retention setting, the window shows that closed chat with its closing line until the next message starts a new one. The token count of a first note grows with the list (200 memories of 200 characters is about 10k tokens at most). What was listed lives in main's memory, so the list repeats after every app restart. Only taking a memory back ends the chat: a mode cleared, paused or switched off, or moods hidden by the guess switch, stay in the earlier notes of the current chat until a new one. Ending a chat from the Memory page or with a pause stops a reply in progress; her own `forget` lets the reply finish. Pausing the activity timeline leaves the open module span idle after recording resumes until that window next sends activity, so the first moments after resuming may not count as time. Activity recording starts off on the desktop, so milestones and the Me page stay still until you turn it on. Pauses are a fixed hour, tomorrow at 08:00, or until resumed, and the tray, not the panel, is the place that shows a pause across the day. A mode set while context is paused is kept and shown but not logged, and is sent with the time it was chosen once the pause ends; her tool is refused while paused. Level 1 and level 2 collected nothing in 7a–7b; 7d–7e add them. Voice and typed text reach the mode tool the same way. The Memory and Privacy pages and the chip are checked by e2e and by eye in screenshots only, not on a real desktop session.

---

## 5. Dependencies summary

| Phase | Package | Licence | Why |
|---|---|---|---|
| 1 | none | n/a | drei already covers what's needed |
| 2 | `@pixiv/three-vrm-animation` | MIT | VRMA clips (runway walk, gestures) |
| 2 | `@gltf-transform/core`, `@gltf-transform/extensions` (dev) | MIT | Wardrobe pipeline |
| 3 | `electron`, `electron-builder` (dev) | MIT | Desktop shell and packaging |
| 5 | `@anthropic-ai/sdk` 1.20.0 | Apache-2.0 | Conversation engine (pulls in `standardwebhooks` MIT, `json-schema-to-ts` MIT, `@opentelemetry/api` Apache-2.0) |
| 5 | `sherpa-onnx-node` | Apache-2.0 | Local VAD, wake word, speech to text, text to speech |
| 5 | SQLite | n/a | `node:sqlite` built into Electron's Node if 3a confirms it, otherwise `better-sqlite3` |

Deliberately not used:
- a local LLM / Ollama (RAM);
- Porcupine (proprietary key);
- Mixamo animations (their terms forbid redistributing the files in a public repo);
- zod (hand-written parsers, as the repo already does).

## 6. Risks and unknowns

| Risk | Status | Plan |
|---|---|---|
| Floating always-on-top companion and global hotkey on GNOME Wayland | unknown | Spike 3a, with options A/B/C and the extension fallback |
| Body triangles under the stand-in's dress | unknown | Spike 2c |
| Garment volume for 29 categories | known gap | Pipeline plus decision 3 |
| Procedural catwalk quality | unknown | Ship it, judge it, swap in a clip if needed |
| Speech latency and accuracy on this CPU | unknown | Measure in 5b before choosing models |
| RAM (about 4 GiB free) | inferred tight | Destroy closed windows, lazy voice process, measure idle RAM in 3a |
| Electron sandbox and AppArmor | measured restriction | `.deb` ships the profile; you run one `sudo` step for development |

## 7. Setting up Claude access (Phase 5, when we get there)

ORCA's conversation engine uses the zero-argument SDK client, which picks up your credentials automatically:

```bash
ant auth login   # or set ANTHROPIC_API_KEY
```

`ant auth login` signs in to a Claude Console account (separate from claude.ai). If Claude Code ever warns that its own `/login` is expiring or has ended, run `/login` there first. Otherwise Claude Code can switch to this sign-in without asking, which sends the conversation so far to the Console organization and bills it.

The packaged app also accepts an API key entered in Settings, stored in the OS keyring.

## 8. Decisions (made 2026-12-10)

1. **Cloud model for conversation: approved.** Conversation text goes to Claude (`claude-opus-5-5`). Audio stays local.
2. **Conversation loop runs locally: approved.** Messages API tool loop in the Electron main process, history in local SQLite. No Managed Agents.
3. **Garments are generated by the AI and kept off GitHub.**
   - The *generator* is generic code and stays public in `src/wardrobe/generate/`, so forkers can use it. It builds garments in the browser as offset shells of the base body (copying its skin weights) and procedural skirts and gowns weighted between hips and legs, with procedural fabric patterns. No `.glb` files are produced.
   - The garment *designs* (recipe files) live in `wardrobe-private/items/`, which is gitignored.
   - A fresh clone has no generated clothes. The app falls back to the stand-in's built-in dress.
   - The licence gate from 2.5 still applies to anything placed in `public/`.
4. **Mood guessing: allowed, replacing the original "no emotion inference" rule.** Boundaries:
   - Guesses come only from what you say to ORCA (words and, later, tone of voice in a conversation you started). Never from activity monitoring, typing speed or app usage.
   - A guess is stated openly ("you sound a bit drained, am I right?") so you can correct it. It is never silently acted on.
   - Guesses are stored only as memories you can see and delete (2.7), and only while memory is on.
   - A "mood guesses" switch in Settings turns it off entirely.
   - The "no productivity inference" and clinical-information rules stay.
5. **Electron: approved.**
6. **Defaults.**
   - Greeting at startup: **on**.
   - Check-ins: on, limited to 2 a day, with quiet hours and snooze (recommended default, unchanged).
