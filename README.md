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
- The tray menu has Open world, Show companion, Greet me at startup, Mode (None, Coding, Studying, Working, Relaxing), Focus (25, 50 or 90 minutes, or Until I stop; while one runs, its time left or over, End focus, and Check-in settings…), Privacy and memory…, Voice… (with Start listening and Stop listening when voice is on), Start on login, Set up a keyboard shortcut… and Quit. With "Greet me at startup" on (the default), she waves and says hello once when ORCA starts.
- **Reminders.** The Inbox has a Reminders section in the desktop app: write what to be reminded of, then press In 10 minutes, In 1 hour or Tomorrow at 9:00, or pick a time. ORCA reminds you even with every window closed, as long as it runs in the tray: a desktop notification from ORCA with Snooze 10 min and Done, an inbox entry, and her "Psst, you have a reminder." (in the next window you see, if none was on screen). Clicking the notification opens the Inbox. A reminder that came due while ORCA was not running shows at the next start, marked late. The browser app has no reminders, because a closed tab cannot fire one.
- **Keyboard shortcut.** "Set up a keyboard shortcut…" in the tray shows exactly what it will add to GNOME (one custom shortcut, "ORCA companion", running `orca --toggle`) and lets you pick the keys (`<Super><Alt>o` by default) before you confirm. Your other shortcuts are kept. "Remove keyboard shortcut" in the tray takes it out again; so does GNOME Settings, Keyboard, Custom Shortcuts. Installed app on GNOME only.
- **Chat with her.** The round button by her feet grows the companion into a chat, with the cursor in the message box; the − button at the top right puts her back where she was. Write a message and press Enter (Shift+Enter for a new line). Her reply streams in; Stop ends it early. She can set and list reminders, add a dream or mark one as come true, and open a page of the world when you ask. She can also put a piece from her wardrobe on, or wear an outfit you saved, by name ("try on Mini handbag", "wear my Picnic outfit"): it shows at once in the world and on the companion, Undo in the wardrobe takes it back, and a piece still locked waits for its milestone. She also sets your mode when you tell her what you are doing, and remembers something when you ask her to (see Context, modes and memory). Each thing she does shows as a line with a tick. New chat starts over; a conversation also starts over after 6 hours without a message. Chat settings choose who answers (Claude by default, or OpenRouter's free models), show where her Claude access comes from, how long conversations are kept (30 days by default) and the model (Claude Opus 5.5, Sonnet 5.5 or Fable 5.2, or a free model on OpenRouter), and have Delete all conversations.
- "Start on login" is off until you tick it. It writes `~/.config/autostart/com.orca.app.desktop`, and only works in the installed app.
- The desktop app keeps its data in `~/.local/share/orca/orca.db`, separate from the browser app. It starts empty.
- `npm run desktop` and the installed app share that data file and run as one instance, with one profile folder, `~/.config/com.orca.app`. Whichever starts second hands its command line to the one already running and quits, so a source checkout does not run next to the installed app.
- The browser app is unchanged and does not need any of this.

How it works: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#desktop-shell), [ADR 0008](docs/adr/0008-context-and-memory.md), [ADR 0009](docs/adr/0009-focus-and-check-ins.md), [ADR 0010](docs/adr/0010-optional-extensions.md), [ADR 0001](docs/adr/0001-desktop-shell.md), [ADR 0004](docs/adr/0004-shared-state.md), [ADR 0005](docs/adr/0005-conversation-engine.md) and [ADR 0006](docs/adr/0006-voice.md).

### Focus sessions and check-ins

- **Focus.** A timer she keeps for you, and only when you start it: from the tray's Focus menu, from Focus… beside Mode in her expanded chat and the world's Chat tab (25, 50 or 90 minutes, or Until I stop; it then shows the time left or over, with End focus), from the Focus page (the ⚙ button, or Check-in settings… in the tray), or by asking her ("start a 25 minute focus", from 5 to 180 minutes, or until you stop). Starting replaces a running one. ORCA keeps no totals, streaks or history of sessions. The last 20 context events on the privacy page show when sessions started and ended, until you clear them. Her notes about a running session, and the sessions she started or ended for you, stay with that conversation until it is deleted.
- **At the end** she says the time is up, with Keep going and Take a break, in every window (as a desktop notification with the same buttons when she is not on screen). It always shows, even in quiet hours.
- **Check-ins.** If a session runs long (60 minutes past its planned end, or 90 minutes into one with no end), she may check in with one short line, at most twice a day by default (1 to 3), never in quiet hours (22:00 to 08:00 by default), and at least an hour apart. Her line offers Take a break, Keep going and No more today. No more today holds check-ins until 08:00 the next day, and a session's planned end still shows. The Focus page turns them off, sets the daily limit and quiet hours, and snoozes them for an hour or until tomorrow morning. If ORCA cannot read the stored check-in settings, it turns check-ins off, and the Focus page says so until you change a setting. They depend only on a session you started and the clock, never on anything you do on this computer. They are on by default.
- While a session runs she is told one line about it ("Focus session: started 09:10, 50 minutes, 20 left"), with modes on or off, unless context is paused; the session itself still runs. Notes already in a chat keep their line until a new chat. Her focus tools work while context is paused.
- For tests, `ORCA_E2E_FOCUS_MINUTE_MS=200` makes a minute last 200 ms in main's focus and check-in timing (any whole number from 1 to 60000), next to `ORCA_E2E_ASSISTANT=scripted` and `ORCA_E2E_HIDE_WINDOWS=1`.

### Context, modes and memory

Desktop app only. Main holds all of it, in the data file, so it is the same in every window and survives a restart.

- **Mode.** Tell her what you are doing: Coding, Studying, Working or Relaxing. Set it from the tray's Mode menu, from the Mode choice in her expanded chat (the compact companion is unchanged), from the privacy panel, or by telling her ("I'm coding now", typed or spoken). She answers with one short line in every window. The mode reaches her as one line in the note after each of your messages, such as "Mode: Coding, since 14:03" (or "since Friday 09:00" when it began on another day), and changes nothing else yet.
- **Memory.** She remembers only through her `remember` tool, when you ask her to or share something plainly meant to be kept, and says so. Each save shows in the chat as "Remembered: …" with an Undo button, in every window showing the chat. She keeps no health or clinical details and no passwords or other secrets, and refuses to save them, with the reason. Up to 200 memories of 200 characters. The Memory page (tray, chat settings or the privacy panel) lists them by kind, and lets you edit or delete each one, pause memory, switch off her guessing how you feel, and Forget everything behind a confirmation. Editing or deleting one, pausing memory or Forget everything ends the current chat, so nothing you took back is sent to Claude, or OpenRouter, again, unless ORCA cannot save the end of the chat, as on a full disk, and restarts before it can. Asking her to forget one ends the chat once she has answered, with a line under her reply in every window: your next message, typed or spoken, starts a new chat, even after a restart. The rest of that reply still sends the chat so far. Undo on her line keeps the chat going, since you said it there. Deleting overwrites the memory in the data file's memory table at once, but the conversation where she saved it, and every conversation whose notes listed it, keep that text until they are deleted: with Delete all conversations in chat settings, or once they are older than the number of days set there (30 by default). Forget everything can delete every conversation too.
- **Mood guesses.** She may guess how you feel from what you say to her, never from what you do. She states a guess so you can correct it, and keeps one only if you confirm it, as a memory of kind mood you can see and delete. "Let her guess my mood" is on by default; off, she is told not to guess, cannot save a mood, and from your next message is not told the moods she kept, though notes already sent in the current chat keep them until a new chat. Kept moods stay on the Memory page for you to delete.
- **Privacy and memory.** One page in the world window shows what ORCA collects and where it goes; the Modes switch (on by default; off clears the mode and hides its controls); Level 1, App category (off by default; see Optional extensions); Level 2, Things you hand her, with the VS Code switch (off by default); Pause context (for an hour, until tomorrow morning, or until you resume; the tray shows the end); the last 20 context events, with Clear; and the activity timeline. Nothing is monitored beyond what you tell ORCA.
- **Activity timeline.** Off until you turn it on, on the privacy page or in the world's Activity tab, which says what it keeps first: generic labels of what you do in ORCA, on this computer, for 14 days, and what milestones count from, kept beyond that (see Privacy). Milestones and the Me page count only from it. You can pause it the same way as context, or turn it off again. She reacts to what you do in ORCA either way.

### Optional extensions (both off, both yours to install)

Two small extensions give her a little more context, and each has its own switch on the privacy page, off until you turn it on. They are shipped as source in `extensions/`, for you to read and install yourself. ORCA never installs, enables or configures either, and neither reads window titles, keystrokes, the clipboard or the screen.

- **App category** ([`extensions/gnome-shell/orca-app-category@orca.app`](extensions/gnome-shell/orca-app-category@orca.app/README.md)), a GNOME Shell 50 extension. While "Tell her the kind of app I am in" is on and context is not paused, it tells ORCA one word for the app in front of you: code, terminal, browser, documents or other, worked out from the app's id and desktop-file categories only. She is told that word in her note with each message ("The app in front of them: code."), which is saved with that conversation and deleted with it, and a category that stayed for a minute joins the context log. It is never a timeline entry. Turning the switch off or pausing context stops new words, but the words already in a chat's notes still go with each later message of that chat until a new chat. While the extension is enabled, any program you run outside a sandbox can ask it for the same word, whether or not ORCA is running; apps in a Flatpak or Snap sandbox cannot, unless their sandbox gives them a way out, and turning the extension off in GNOME's Extensions app stops it entirely. The privacy page shows whether it is running.
- **Send selection to ORCA** ([`extensions/vscode`](extensions/vscode/README.md)), a VS Code extension with one command. While "Let VS Code send me text" is on, ORCA listens on a private socket in `$XDG_RUNTIME_DIR/orca` (only your user can open it) and takes the selected text (up to 20,000 characters) and its language, and nothing else. It waits above her chat as "From VS Code: 12 lines of TypeScript" with a preview, Send and Discard, and **nothing is sent until you press Send**. It then goes with that message, is kept with that conversation and is deleted with it. A newer share replaces one still waiting, and while context is paused ORCA refuses shares with its reason.
- For tests, `ORCA_E2E_APP_HOLD_MS` shortens the minute a category must stay before it is logged, and `ORCA_E2E_SHARE_DIR` moves the socket's folder.
- Both were tested with stand-ins: the GNOME extension's bus code and ORCA's watch together under plain `gjs` on a private bus, and the VS Code command against a fake of VS Code's API and ORCA's real socket server. Neither has been run inside its real host.

### Setting up Claude access

Chat uses Claude through Anthropic's API, billed to your Anthropic account: Claude Opus 5.5 (`claude-opus-5-5`) by default, or Claude Sonnet 5.5 (half the price) or Claude Fable 5.2 (the most capable, twice the price), chosen in chat settings. ORCA offers only models that take everything its requests send. ORCA uses the first access it finds, in this order:

1. `ANTHROPIC_API_KEY` in the environment ORCA starts in.
2. An API key pasted in the chat settings. ORCA stores it only if your desktop has a keyring to encrypt it with (GNOME Keyring or KWallet); otherwise it says so and keeps nothing. The key stays in ORCA's main process: the chat page only ever learns that a key is saved, and can remove it.
3. A sign-in from Anthropic's CLI: `ant auth login` (a Claude Console account, separate from claude.ai).

A saved key comes before the sign-in, so a sign-in that has expired cannot hide a key you pasted to replace it. Without any of these, she tells you how to set it up and nothing is sent.

### Chatting through OpenRouter's free models

Claude stays the default. To chat for free instead, choose "OpenRouter, free models" in chat settings, paste an OpenRouter API key, press "Choose a free model…" and pick one. ORCA asks OpenRouter for its list then, or when you press Refresh, and shows only free models that can use her tools. It picks none for you: until you pick one, she says to. Your choice is kept, and shown, even if it later leaves the free list, but ORCA sends nothing to a model that is no longer free. For a model whose id does not end in `:free`, it checks the list again at most once an hour while you chat. Switching between Claude and OpenRouter, like changing the model, starts a new chat.

- **Where your messages go.** Everything the Chat item under Privacy lists goes to OpenRouter and to the company that runs the free model you picked, instead of to Anthropic. Whether they may log it or use it for training depends on that company and on your OpenRouter privacy settings (openrouter.ai/settings/privacy); some free models work only if those settings allow it. Chat settings say this beside the switch, before you turn it on, and the note under the chat names OpenRouter while it is chosen.
- **Limits.** Free models allow 50 requests a day, or 1000 a day once your OpenRouter account has bought at least 10 credits. A reply where she uses a tool takes more than one request. When the limit is reached she says so plainly.
- **The key** is kept like an Anthropic key: only with a keyring to encrypt it, in ORCA's main process, never shown again or logged. It leaves this computer only in requests to OpenRouter. Asking for the model list sends no key.
- **Her tools** are the same: reminders, dreams, modes, focus, memory and the wardrobe. How well a free model uses them depends on the model.
- Every test runs against a local fake of OpenRouter; ORCA has never been tested against the real one.

`npm run assistant:stats` prints each turn's time to first text, total time and token use (input, cache read, cache write, output) from the data file, without any message text. `npm run assistant:smoke` sends two short real turns and prints the same numbers; it bills your account, so it only runs when you start it.

### Talking to her

Voice is off until you turn it on. Open it from the tray (Voice…), from Chat settings, or from the microphone button's "Set up voice". The page says what voice does and lists the three speech models it needs, each with its size, where it is downloaded from and its licence, before anything is fetched. Nothing downloads until you press Download. Each file is checked against its published checksum before it is used, and a file that fails the check is deleted. With the defaults the three are about 163 MB (Silero VAD, Moonshine tiny and Kokoro, all open licences), kept in `~/.local/share/orca/voice/`. Then turn voice on and set her speaking speed on the same page.

A microphone button appears beside the chat button, and beside Send in the chat. Press it (or focus it and press Space or Enter), say something, and pause: after a short silence she turns what you said into text, sends it to Claude (or OpenRouter, if you chose it) as a chat message, and speaks the reply a sentence at a time. The message and her reply are in the chat like any other. Press the button while she is speaking and she stops, and so does the reply, and she listens. Pressing it while she listens sends what you have said so far. If she hears nothing for eight seconds she says so. To end without the microphone, use the button beside it. While she listens it is an ×, which cancels and sends nothing. While she speaks it is a square, which stops her and her reply. Escape in her window does the same, unless it is closing the Focus choices, and so does Stop in the chat while she answers. If her window is hidden, closed or reloads, she stops listening or falls silent, and the reply finishes as text. The tray has Start listening, Stop listening and Stop talking too. A message you type is never read aloud, even one sent while she is still finishing a spoken reply.

**She looks present.** In the desktop app her twin follows the conversation in every window. She leans in, tilts her head and looks at you while she listens, looks thoughtful while she works on a reply (typed or spoken), and gestures and nods while she speaks. In the companion her mouth follows the sound of her own voice. In the world window, which plays no audio, her mouth moves gently while she talks. None of this is activity: listening, thinking over a chat turn and talking are never recorded in the activity history or the timeline, and typing in her chat box no longer counts as editing.

**Chat from the world, too.** The world page has a Chat tab beside Wardrobe, Activity and Milestones (desktop app only). It is the same conversation as the companion's: a message sent from either window shows in both, and she answers one thing at a time in both. A message she could not answer goes back only to the message box of the window it came from. A spoken message comes from the window whose microphone button you pressed, and Start listening in the tray counts as the companion's. The compact companion has no message box, so when she cannot answer what you said to it, your words are not kept, and she says aloud what went wrong. The tab has the microphone, Cancel and Stop buttons; pressing the microphone there shows the companion first, because only her own window holds the microphone and plays her voice.

**Interrupting her, a wake word and the microphone.** Two switches on the voice page are off until you turn them on.

- *Let me interrupt her by talking.* While she is speaking, her window keeps the microphone open and a small voice-activity model on this computer listens only for whether someone is speaking. If someone speaks over her for about two thirds of a second (a guess, unmeasured), she stops, her reply stops, and she listens, starting from the words you had just begun. Nothing is turned into text or sent unless that happens, and only the last moment of sound, under a second, is held in memory, never written. How well it tells you from her own voice is unmeasured in a real room, so try it before relying on it.
- *Listen for "Hey Orca".* While this is on, voice is on, her window is shown and she is ready (not answering a message, typed or spoken), her window keeps the microphone open and a small keyword model on this computer listens for the phrase and nothing else. It keeps nothing, turns nothing into text and sends nothing. When it hears "Hey Orca" she listens, as if you had pressed her button. The keyword model (about 16 MB, from the `kws-models` release of `k2-fsa/sherpa-onnx`, Apache-2.0) is its own download with its own button, apart from the three speech models. Its SHA-256 comes from the release's `checksum.txt`, and the download is checked against it like the others. ORCA has never downloaded or run it, so its accuracy is unmeasured, and the file names inside its archive and the way "Hey Orca" is split into the model's word pieces are guesses, checked only the first time it is used. If a piece is missing, the wake word says it could not start and the rest of voice keeps working.

Whenever the microphone is open for either, an amber banner says so on her (compact and expanded), in the tray's tooltip and menu, on the voice page and on the privacy page. It is not the pulsing "Listening" of a press. When "Hey Orca" or speaking over her starts her listening, the banner and the tooltip stay and say why ("Listening because you said Hey Orca", "Listening because you spoke over her"). Only a listen you started with her button has no banner, just her "Listening…". You can pause or turn off the wake word from the tray, the voice page or the privacy page, and turn off interrupting from the tray or the voice page. Pause context pauses the wake word too. If "Hey Orca" has just started her listening, any of those ends that listen at once and nothing you said in it is turned into text or sent. A listen you started with her button is yours, so they leave it alone. Hiding her closes the microphone, so the wake word waits until she is shown again. A pause lasts until you resume it, across restarts, and the buttons say so ("Pause wake word until I resume"); the switches are remembered too, unless ORCA cannot save the change, as on a full disk. Then a switch, a pause or a resume still takes effect at once, but it lasts only until ORCA quits, and the voice page, the privacy page and the tray say so beside it.

The microphone section of the voice page has an input device picker (the system default, or one you choose, remembered, falling back to the default when it is unplugged) and a Test microphone button that opens the microphone for about four seconds and shows a live level. The test needs voice on, her ready and her window shown. It keeps nothing and sends no sound anywhere: her window measures the level and tells ORCA a number. The device list fills in the first time she opens the microphone.

**Privacy.** All speech processing is local. The microphone sound, the speech models and her voice stay on this computer, and no audio is ever written to disk or kept after it has been turned into text. The text of what you said goes to Claude, or to OpenRouter if you chose it, with a note that you said it aloud and the same context as a typed message (see Privacy), and like any message it is kept in your chat history on this computer. What the microphone hears depends on what you switched on. With both switches off it is open only while she is listening after you press her button, and for the few seconds of a Test microphone you press, which is when your system's microphone indicator shows; while she listens it hears your words, which become text on this computer, and a test only measures how loud it is. With interrupting on it is also open while she talks, and hears only whether someone is speaking. With the wake word on it is also open while she is ready, and hears only for the phrase "Hey Orca". In those two modes it records nothing and sends nothing unless it fires; interrupting holds the last moment, under a second, in memory only. It is handed only to her own window and only while voice is on. Speech is made by a separate ORCA process (`orca-voice`) that is started when you turn voice on and ended when you turn it off; it contains no code that makes a network request and is not given your API key.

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
- Your diary entries, dreams, name and favourites are stored only on this device (in the browser, or in the desktop app's data file) and never enter the activity history. The timeline shows generic labels such as "Visited Dreams" or "Wrote something". Unknown module ids are never echoed. Chat is the one way some of it reaches Anthropic, or OpenRouter if you choose it, as the Chat item below says.
- The activity timeline and the time spent in each area are kept for 14 days, and Clear history in the Activity panel removes them sooner. What milestones and the Me page count from is kept beyond that, and Clear history leaves it: the days you used ORCA (the latest 366), the areas you visited, what you tapped (such as her or the lamp) and how many dreams you marked as come true. There is no backend. In the desktop app recording is off until you turn it on, and the timeline and the time per area are deleted after 14 days even while it is paused or off: ORCA checks when it starts, every hour while it runs, and when the computer wakes.
- A reminder's text stays in the desktop app's data file, its inbox entry and your desktop's notification, unless she reads them in chat, which her instructions allow only when you ask (see Chat). Your twin and the activity history only learn that a reminder arrived.
- **Voice.** Off until you turn it on. Speech is turned into text and back on this computer, by models you approve and download; the only thing voice sends anywhere is the text of what you said, to Claude or OpenRouter, as a chat message marked as said aloud (see Chat). The microphone is closed unless you press her button or Test microphone, and it opens in two more cases only if you switch them on: while she talks, so you can interrupt her, and while she is ready, for "Hey Orca". An amber banner says so whenever it is, and you can pause or turn it off. Only her window can use it, and no audio is recorded or written; interrupting holds the last moment, under a second, in memory only. See Talking to her.
- **Chat.** What goes to Anthropic's Claude, or with OpenRouter chosen to OpenRouter and the company that runs your free model: what you write or say to her, the local time and time zone, her name and yours (if you set one), your mode as one word and when you chose it (only when you have chosen one, modes are on and context is not paused; messages already in a chat keep the mode they were sent with until a new chat), one line about a running focus session you started, saying when it began, how long you set it for and the minutes left or over (with modes on or off, never while context is paused, though notes already in a chat keep it until a new chat), the kind of app in front of you as one word (only if you turned on Level 1 and context is not paused; messages already in a chat keep the word they were sent with until a new chat), text you chose to send from VS Code and its language (only when you press Send in the chat), whether you said each message aloud, whether memory is paused or mood guessing is off, your saved memories (listed in the first note of each conversation and again after an Undo, the end of a memory pause, a change to the mood switch or a restart of ORCA, never while memory is paused; editing or deleting one, pausing memory or Forget everything starts a new conversation at once, and asking her to forget one starts one with your next message), ORCA's instructions for her, the same for everyone, and whatever her tools read or change for you, such as the text of a reminder or dream, or, when she changes what she wears, the name of the piece or saved outfit and of everything she then has on (a name she cannot match lists the names of every piece, or of your saved outfits, so she can ask which one). Her instructions tell her to read your reminders only when you ask about them, and a dream only when you ask her to add one or mark one as come true; when she cannot tell which dream you mean, the dreams that match go too, so she can ask. Nothing else from ORCA or your computer goes to either: not window titles, keystrokes, the clipboard, screenshots or other apps' content. Each request also carries the headers Anthropic's SDK adds for every program that uses it, naming the SDK's version, the operating system (Linux), the processor type and the Node.js version; Claude does not read them. A request to OpenRouter carries the generic headers Node.js's built-in fetch adds and `X-OpenRouter-Title: ORCA`, with no referer and no user id. With OpenRouter, whether the request may be logged or used for training depends on the model's company and your OpenRouter privacy settings, as above. A memory you take back is gone from the list at once, and no later message sends it again, unless you took it back with Undo, which keeps the chat where you said it, or ORCA could not save the end of the chat, as on a full disk, and restarted before it could; when you ask her to forget one, the requests that finish her reply still carry the chat's earlier notes. The stored conversations that saved or listed it keep that text until they are deleted. The conversation history stays in the desktop app's data file and is sent back with each message of the same conversation, as the API needs. Conversations are deleted once they are older than the setting, 30 days by default (1 day to 1 year in chat settings): ORCA checks when it starts, every hour while it runs, and when the computer wakes. Delete all conversations removes them at once. She may guess how you feel from what you write, says the guess so you can correct it, and never acts on it unconfirmed; she does not diagnose, and she sees nothing you do outside the chat.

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
