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
- Closing the world window keeps ORCA in the tray. A second launch of `orca` shows the world again instead of starting another copy.
- Your twin also floats on the desktop as a small companion: always on top, on every workspace, out of the taskbar. Drag her by the little handle under her feet. She opens where you left her, or in the bottom-right corner.
- `orca --toggle` shows or hides the companion. Whether she is shown is remembered.
- `orca --hidden` starts with no world window. The companion still appears if she was showing last time.
- The tray menu has Open world, Show companion, Greet me at startup, Voice… (with Start listening and Stop listening when voice is on), Start on login, Set up a keyboard shortcut… and Quit. With "Greet me at startup" on (the default), she waves and says hello once when ORCA starts.
- **Reminders.** The Inbox has a Reminders section in the desktop app: write what to be reminded of, then press In 10 minutes, In 1 hour or Tomorrow at 9:00, or pick a time. ORCA reminds you even with every window closed, as long as it runs in the tray: a desktop notification from ORCA with Snooze 10 min and Done, an inbox entry, and her "Psst, you have a reminder." (in the next window you see, if none was on screen). Clicking the notification opens the Inbox. A reminder that came due while ORCA was not running shows at the next start, marked late. The browser app has no reminders, because a closed tab cannot fire one.
- **Keyboard shortcut.** "Set up a keyboard shortcut…" in the tray shows exactly what it will add to GNOME (one custom shortcut, "ORCA companion", running `orca --toggle`) and lets you pick the keys (`<Super><Alt>o` by default) before you confirm. Your other shortcuts are kept. "Remove keyboard shortcut" in the tray takes it out again; so does GNOME Settings, Keyboard, Custom Shortcuts. Installed app on GNOME only.
- **Chat with her.** The round button by her feet grows the companion into a chat, with the cursor in the message box; the − button at the top right puts her back where she was. Write a message and press Enter (Shift+Enter for a new line). Her reply streams in; Stop ends it early. She can set and list reminders, add a dream or mark one as come true, and open a page of the world when you ask. Each thing she does shows as a line with a tick. New chat starts over; a conversation also starts over after 6 hours without a message. Chat settings show where her Claude access comes from, how long conversations are kept (30 days by default) and the model (Claude Opus 5.5, Sonnet 5.5 or Fable 5.2), and have Delete all conversations.
- "Start on login" is off until you tick it. It writes `~/.config/autostart/com.orca.app.desktop`, and only works in the installed app.
- The desktop app keeps its data in `~/.local/share/orca/orca.db`, separate from the browser app. It starts empty.
- `npm run desktop` and the installed app share that data file and run as one instance, with one profile folder, `~/.config/com.orca.app`. Whichever starts second hands its command line to the one already running and quits, so a source checkout does not run next to the installed app.
- The browser app is unchanged and does not need any of this.

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#desktop-shell), [ADR 0001](docs/adr/0001-desktop-shell.md), [ADR 0004](docs/adr/0004-shared-state.md), [ADR 0005](docs/adr/0005-conversation-engine.md) and [ADR 0006](docs/adr/0006-voice.md).

### Setting up Claude access

Chat uses Claude through Anthropic's API, billed to your Anthropic account: Claude Opus 5.5 (`claude-opus-5-5`) by default, or Claude Sonnet 5.5 (half the price) or Claude Fable 5.2 (the most capable, twice the price), chosen in chat settings. ORCA offers only models that take everything its requests send. ORCA uses the first access it finds, in this order:

1. `ANTHROPIC_API_KEY` in the environment ORCA starts in.
2. An API key pasted in the chat settings. ORCA stores it only if your desktop has a keyring to encrypt it with (GNOME Keyring or KWallet); otherwise it says so and keeps nothing. The key stays in ORCA's main process: the chat page only ever learns that a key is saved, and can remove it.
3. A sign-in from Anthropic's CLI: `ant auth login` (a Claude Console account, separate from claude.ai).

A saved key comes before the sign-in, so a sign-in that has expired cannot hide a key you pasted to replace it. Without any of these, she tells you how to set it up and nothing is sent.

`npm run assistant:stats` prints each turn's time to first text, total time and token use (input, cache read, cache write, output) from the data file, without any message text. `npm run assistant:smoke` sends two short real turns and prints the same numbers; it bills your account, so it only runs when you start it.

### Talking to her

Voice is off until you turn it on. Open it from the tray (Voice…), from Chat settings, or from the microphone button's "Set up voice". The page says what voice does and lists the three speech models it needs, each with its size, where it is downloaded from and its licence, before anything is fetched. Nothing downloads until you press Download. Each file is checked against its published checksum before it is used, and a file that fails the check is deleted. With the defaults the three are about 163 MB (Silero VAD, Moonshine tiny and Kokoro, all open licences), kept in `~/.local/share/orca/voice/`. Then turn voice on and set her speaking speed on the same page.

A microphone button appears beside the chat button, and beside Send in the chat. Press it (or focus it and press Space or Enter), say something, and pause: after a short silence she turns what you said into text, sends it to Claude as an ordinary chat message, and speaks the reply a sentence at a time. The message and her reply are in the chat like any other. Press the button while she is speaking and she stops, and so does the reply, and she listens. Pressing it while she listens sends what you have said so far. If she hears nothing for eight seconds she says so. To end without the microphone, use the button beside it. While she listens it is an ×, which cancels and sends nothing. While she speaks it is a square, which stops her and her reply. Escape in her window does the same, and so does Stop in the chat while she answers. If her window is hidden, closed or reloads, she stops listening or falls silent, and the reply finishes as text. The tray has Start listening, Stop listening and Stop talking too. A message you type is never read aloud, even one sent while she is still finishing a spoken reply.

**She looks present.** In the desktop app her twin follows the conversation in every window. She leans in, tilts her head and looks at you while she listens, looks thoughtful while Claude works on a reply (typed or spoken), and gestures and nods while she speaks. In the companion her mouth follows the sound of her own voice. In the world window, which plays no audio, her mouth moves gently while she talks. None of this is activity: listening, thinking over a chat turn and talking are never recorded in the activity history or the timeline, and typing in her chat box no longer counts as editing.

**Chat from the world, too.** The world page has a Chat tab beside Wardrobe, Activity and Milestones (desktop app only). It is the same conversation as the companion's: a message sent from either window shows in both, and she answers one thing at a time in both. A message she could not answer goes back only to the message box of the window it came from. A spoken message comes from the window whose microphone button you pressed, and Start listening in the tray counts as the companion's. The compact companion has no message box, so when she cannot answer what you said to it, your words are not kept, and she says aloud what went wrong. The tab has the microphone, Cancel and Stop buttons; pressing the microphone there shows the companion first, because only her own window holds the microphone and plays her voice.

**Privacy.** All speech processing is local. The microphone sound, the speech models and her voice stay on this computer, and no audio is ever written to disk or kept after it has been turned into text. The text of what you said goes to Claude, exactly as if you had typed it, with the same time and names and the same things her tools read (see Privacy), and like any message it is kept in your chat history on this computer. The microphone is open only while she is listening, which is when your system's microphone indicator shows; it is closed the moment you stop talking, and it is handed only to her own window and only while voice is on. Speech is made by a separate ORCA process (`orca-voice`) that is started when you turn voice on and ended when you turn it off; it contains no code that makes a network request and is not given your API key.

The browser app has no voice. Until the models are approved and downloaded, voice runs only in the tests, against a scripted engine; `npm run voice:bench -- --models <dir>` measures real models once they are on disk, and downloads nothing.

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
| Text field focused | working (sustained) | |
| Diary entry opened | reading (sustained) | |
| Async work pending over 600 ms | thinking (sustained) | |
| You talk to her (voice), or a chat turn runs, or she speaks | listening, thinking, talking (sustained, desktop app) | |
| Tap on Muse or a world prop | interacting | 3 |
| Inbox note received | notification | 4 |
| Dream ticked off | celebrating | 5 |
| No input for 60 s or tab hidden | idle | |

A priority belongs to a short performance. A performance interrupts another only when its priority is higher, and any performance plays over the sustained states. Without a performance she shows the first sustained state that holds, in this order: the conversation (listening, thinking or talking), idle while you are away, thinking, working, reading. With none of them she is idle.

From your activity she never infers mood, never scores productivity, and milestones never reward work volume. In chat she may guess how you feel from what you write, and says so (see Privacy).

## Privacy

- Events carry categories only: no titles, record contents, names or IDs. The TypeScript types enforce this.
- Your diary entries, dreams, name and favourites are stored only on this device (in the browser, or in the desktop app's data file) and never enter the activity history. The timeline shows generic labels such as "Visited Dreams" or "Wrote something". Unknown module ids are never echoed. Chat is the one way some of it reaches Anthropic, as the Chat item below says.
- Activity history is kept for 14 days and can be cleared from the Activity panel. There is no backend.
- A reminder's text stays in the desktop app's data file, its inbox entry and your desktop's notification, unless you ask her about your reminders in chat (see Chat). Your twin and the activity history only learn that a reminder arrived.
- **Voice.** Off until you turn it on. Speech is turned into text and back on this computer, by models you approve and download; the only thing voice sends anywhere is the text of what you said, to Claude, as a chat message (see Chat). The microphone is open only while she listens and only for her window, and no audio is recorded or kept. See Talking to her.
- **Chat.** What goes to Anthropic's Claude: what you write to her, the local time, her name and yours (if you set one), and the text of any reminder or dream she reads or changes for you. She reads your reminders only when you ask about them, and a dream only when you ask her to add one or mark one as come true; when she cannot tell which dream you mean, the dreams that match go too, so she can ask. Nothing else from ORCA or your computer goes to Claude. The conversation history stays in the desktop app's data file and is sent back with each message of the same conversation, as the API needs. Conversations are deleted once they are older than the setting, 30 days by default (1 day to 1 year in chat settings): ORCA checks when it starts, every hour while it runs, and when the computer wakes. Delete all conversations removes them at once. She may guess how you feel from what you write, says the guess so you can correct it, and never acts on it unconfirmed; she does not diagnose, and she sees nothing you do outside the chat.

## Performance

- three.js loads lazily after first paint. The initial JS is about 110 kB gzipped.
- One WebGL context serves every view. Geometry is cached and shared between instances.
- The render loop stops when no view is mounted or the tab is hidden. Thumbnails render at 30 fps, or 24 on low tier.
- Low tier is chosen for software renderers, small touch screens and low-memory devices. It lowers resolution and drops decorative lights.
- `prefers-reduced-motion` removes spins, hops and oscillation, and poses snap instead of animating. While she talks her mouth holds still, slightly open, in every window instead of following her voice.
- Without WebGL, an SVG portrait driven by the same engine takes over.

## Browser support

Current Chrome, Edge, Firefox and Safari (desktop and mobile). WebGL2 is preferred, and WebGL1 works.

## License

[MIT](LICENSE)
