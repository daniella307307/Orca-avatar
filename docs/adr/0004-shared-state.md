# 0004. Shared state and the companion window

Status: accepted

## Context

Phase 4 adds a second window, the floating companion. Two windows that each persist whole stores to `localStorage` lose each other's updates: the last full write wins. Activity history is worse, because each window would fold only its own events. Phase 5 also needs main to read the data (conversation, reminders that fire with every window closed). So main becomes the single writer of shared state, and the companion becomes a lean second page that joins it.

The web build must not change: same stores, same `localStorage` keys, same behaviour.

## Decision

### Storage: SQLite in main, a synchronous copy in each window

- **File.** `desktop/src/state/db.ts` opens `$XDG_DATA_HOME/orca/orca.db` (only an absolute `XDG_DATA_HOME` counts, else `~/.local/share/orca`) with `node:sqlite`. The directory is mode 0700 and the file 0600. WAL journal, `synchronous=NORMAL`, and a 5 s busy timeout, so a write waits out another connection's lock instead of failing at once. Schema version 1 is one STRICT table, `kv (key, value, updated_at)`. `PRAGMA user_version` drives migrations, so Phase 5 adds tables as version 2. A file from a newer ORCA is refused. If the file cannot be opened, the app runs on an in-memory database and logs that this session is not saved.
- **One blob per store.** Each persisted store keeps its key and its JSON (`orca.closet.v1`, `orca.me.v1` and so on), exactly as zustand writes it to `localStorage` in the browser. Main does not parse store contents.
- **Replica.** The sandboxed preload asks main for a snapshot with `ipcRenderer.sendSync` before any page script runs (`src/platform/replica.ts`). Reads come from that copy, so `StateStorage` stays synchronous and stores hydrate at import time as they do from `localStorage`. A write updates the copy at once and goes to main with `send`, in order.
- **Protocol.** Main commits each write, bumps a revision, sends `{revision, key, value}` to every other window, and answers the writer. A window ignores a change whose revision is already in its snapshot, and a change to a key it still has unanswered writes to: main will commit those after the change, so main's order wins everywhere and all windows converge. Every write is answered, stored or not. A write main did not store (a refused key or value, or a database error such as a locked or full disk) is answered `{committed: false, value}` with main's value for the key, or null for a key pages may not read, so `shell.*` never reaches a page. Once no later write of its own to that key is pending, the writer's copy takes that value and its store rehydrates, which also brings in any change from another window it skipped while waiting.
- **No snapshot, no writes.** If main cannot read its values when a window starts, the snapshot answer is null, never empty values. The window starts at defaults, still follows main's broadcasts, and its replica refuses every write for the session and logs why, so it cannot save defaults over the stored data. A failure inside any handler of a page's message is logged in main rather than thrown out of the IPC listener.
- **Rehydrate.** `src/platform/storage.ts` keeps a registry of persisted stores by storage key (`shareStore`). When another window's change lands, the store that owns that key calls `persist.rehydrate()`. Zustand's rehydrate does not write back, so nothing echoes to main. Keys with no store just update the copy.
- **Trust boundary.** Pages are outside main's trust. IPC answers only `app://orca/` frames. Keys must match `^orca\.[a-z0-9][a-z0-9.-]{0,63}$`, values must be strings up to 8 MiB, and pages cannot write `orca.activity.v1` or `orca.companion.shown` (main owns them; the second is `'true'` or `'false'`, set at startup and on every show and hide, and the world window hides its own floating Muse while it is `'true'`) or anything under `shell.` (main's own settings, never sent to pages).
- **The contract.** Every channel and payload is typed once in `src/platform/contract.ts`. `window.orca` exposes `appInfo`, `storage`, `activity`, `claimOnce` and `startupGreeting`, nothing else. Phase 4c adds `reminders`, `shortcut`, `onNavigate` and `activity.takeHeld` (below).

- **One instance per data file.** The single-instance lock lives in Electron's profile folder, and Electron would derive that folder from package.json's `name` in a source checkout (`~/.config/orca`) and from the product name when installed (`~/.config/ORCA`). That made two locks over one `orca.db`, so `npm run desktop` and the installed app could both run, each believing it was the only writer. Main sets the profile folder to `<appData>/com.orca.app` for both before taking the lock (`profileDir` in `desktop/src/shell/launch.ts`), unless `--user-data-dir` was given, as every test launch does. The folder holds only Chromium's profile; ORCA's data stays in `orca.db`, so the move loses nothing.

### Activity: one history, one stream

- **History in main.** `src/activity/historyLog.ts` holds the pure reducer (`reduceHistory`, `addModuleTime`, `foldActivity`, `closeWindow`), with no zustand or DOM imports. In the browser the history store runs it as before. On desktop every window sends its records to main, main folds them, saves `orca.activity.v1`, and broadcasts it. The renderer's history store only reads. "Clear history" is a command to main.
- **Module time.** A module span belongs to the window that opened it with `route.changed`. Only the world window has routes, so only the world accrues module time. The span pauses when that window goes idle and ends when it closes.
- **Presence.** Each window reports its own idle and active (`desktop/src/state/presence.ts`). The person is away only when every open ORCA window is idle. Coming back after 30 minutes or more is `session.resumed`. Main sends the person's presence to every window. Nothing outside ORCA's windows is observed.
- **Relay.** Main relays each window's records to the other windows, tagged `relayed` so no window sends them on again (`src/activity/relay.ts`). Relayed: route changes, editing, reading, avatar interactions, notifications, completed tasks. Not relayed, with the reason in `desktop/src/state/hub.ts`: `session.*` (one window's lifecycle; relaying it would make every window greet when one opens), `user.idle` and `user.active` (replaced by the person's presence), and `request.*` (ids are per-window counters that would collide). Each engine ignores its own window's presence events and follows main's.
- **Once per app.** `claimOnce('welcome')` is true for exactly one caller ever (a `shell.once.welcome` row), so the welcome notification appears once however many windows start.
- **Boundary.** Main rebuilds every record from an allow-list per event type (`desktop/src/state/records.ts`) and stamps it with its own clock. A `route.changed` must name one of main's modules, and the reducer reads module names and totals as own properties only, so an id such as `constructor` or `__proto__` cannot reach history.

### The companion window

- **Page.** `companion.html` loads `src/companion/main.tsx`: the avatar on a transparent canvas at the low tier, her speech bubble, and a drag handle. No router, no app shell, no modules, no Google Fonts. It reuses `MuseSurface`, the engine, `useSpeech` and the shared stores. The build emits it as a second Vite entry.
- **Window.** `desktop/src/shell/companion.ts`: 220x340, frameless, transparent, no shadow, not resizable, always on top at the `screen-saver` level, on every workspace, the world's security settings. It is a `toolbar`-type window: on XWayland, Electron 45's `skipTaskbar` never reached `_NET_WM_STATE` (measured), while a toolbar window gets `SKIP_TASKBAR` and `SKIP_PAGER` from the window manager. `setVisibleOnAllWorkspaces` is called on each show, because before the window is mapped it is lost (measured). She is shown with `showInactive`, so she never steals focus.
- **Drag and click.** The handle under her has `-webkit-app-region: drag` and does not cover her, so clicking her still sends `avatar.interacted`. There is no click-through: `setIgnoreMouseEvents` forwarding does not work on Linux, so the window is kept tight instead.
- **Position.** Main saves her position 400 ms after the last move, and on quit. At start it is clamped into the work area of the display it is on; if no connected display holds it, she opens 24 px from the bottom-right corner of the primary display (`placement.ts`).
- **Toggle and tray.** `orca --toggle`, as a first or second launch, shows or hides her. A second launch without flags still opens the world. The tray has Open world, Show companion, Greet me at startup, Start on login and Quit. Her visibility (default shown) and the greeting setting (default on) are `shell.companion.*` rows in the kv table.
- **Startup.** `--hidden` now means no world window. She appears if she was visible last time. With the greeting on, main answers `startupGreeting` with yes once per app start, to her window only. She plays the greeting after her first frame, so the wave is seen. The greeting goes to her engine only: it is not a history entry and is not relayed.
- **Hide, do not destroy.** Hiding keeps the window, so summoning her is instant and a hidden page stops its render loop. The window is built only the first time she is shown.

## Rejected alternatives

- **Stores run in main, windows send intents.** Every store's actions would move to main, and the browser would need a second code path. Too large, and it breaks web parity.
- **Chromium's shared `localStorage` plus `storage` events.** Both windows share the `app://orca` origin, so this works between windows. But main cannot own or read the data, which Phase 5 needs, whole-blob last-writer-wins stays, and history would still be folded per window.
- **Async storage.** Zustand would hydrate after the first render and the UI would flash defaults. The synchronous snapshot avoids that.
- **Field-level merging.** More protocol for a case that needs two windows editing the same store in the same few milliseconds. Not worth it now (see limits).
- **The companion as a `/companion` route of the main bundle.** It would load the router and the module shell. The separate entry measures about 90 MiB less renderer memory than the full app in the same window (below).

## Measurements

Measured 2026-12-11 on the Phase 3 machine (Ubuntu, GNOME on Wayland, XWayland, Electron 45.7.0). Other sessions shared the machine; load average is given per run.

**Broadcast to applied.** `e2e-desktop/companion.spec.ts`, 12 rounds of wearing and removing a piece in the world. Timestamps are on one clock: main's send to the companion, the companion's store after rehydrate, and the first change of her rendered items. Hidden windows.

| Run | Broadcast to store applied, median / max (ms) | Broadcast to re-render, median / max (ms) | Load average |
|---|---|---|---|
| 1 | 1.35 / 4.88 | 2.65 / 12.28 | about 9 |
| 2 | 2.01 / 3.92 | 4.61 / 9.72 | about 4 |
| 3 | 1.46 / 4.33 | 2.82 / 7.73 | about 6 |

The store is applied well within one 60 Hz frame (16.7 ms). The test asserts that. The re-render also stayed inside one frame in all three runs, but hidden windows throttle frames, so it is not asserted.

**Idle RAM.** `npm run desktop:ram -- --scenario=<name> --samples=8`, PSS over the process tree, windows mapped on screen. "ADR timing" is the median of the first four samples, the method of ADR 0001; "settled" is the median of all eight. Load average 3 to 8. The 3b build was re-run the same day to separate drift from change.

| Scenario | ADR timing (MiB) | Settled (MiB) | Breakdown, last sample (MiB) | Before |
|---|---|---|---|---|
| Tray only, companion off | 199 | 199 | browser 77, GPU 35, utility 30, zygotes 28, spare renderer 26 | 3b: 237; 3b build today: 202 |
| Companion only | 444 | 401 | renderer 181, browser 83, GPU 81, utility 28, zygotes 28 | spike: 574; spike's full app in a 240x320 window today: 512 |
| Companion hidden after being shown | 450 | 392 | renderer 177, browser 82, GPU 77 | none |
| World only | 647 | 648 | renderer 369, GPU 148, browser 86 | 3b: 663; spike: 650 |
| World and companion | 782 | 827 | renderers 434 (world) and 162 (companion), GPU 129 | spike: 929 |
| World closed, companion off | 221 | 220 | browser 80, GPU 67, zygotes 33, utility 28 | 3b: 297; 3b build today: 252 |

What the numbers say:

- The companion alone costs 444 MiB at ADR timing, against 512 MiB for the full app in the same window measured the same day: 69 MiB less, almost all of it renderer (about 195 against 282). That is the router, the app shell, the module pages and the room she no longer loads. Against the spike's 574, about 60 of the 130 MiB is day-to-day drift, not this change.
- About 30 seconds later the companion drops to about 400 MiB (renderer 195 to 178, GPU down too). Inferred: V8 and GPU memory reclaimed after idle; the cause was not traced. ADR 0001 guessed a 400 MiB target; she meets it only once settled.
- The 181 MiB left in her renderer is React, three.js, the VRM with its textures and the wardrobe generator. Getting lower means a smaller model or textures, not less app code.
- With the world open, adding her costs 135 to 180 MiB: her renderer (162) plus GPU. The browser, GPU, zygote and utility processes are shared.
- Hiding her frees almost nothing (392 settled). After a toggle-off she costs about 190 MiB over tray only until quit. That is the price of instant summon.
- Tray only matches the 3b build measured the same day (199 against 202). World closed came out 31 MiB lower than the 3b build that day, and world only 16 MiB lower than in 3b. Nothing moved up, so the SQLite file and the hub add no visible memory.

**Window state.** `xprop` on her window: `_NET_WM_STATE_SKIP_PAGER, _NET_WM_STATE_SKIP_TASKBAR, _NET_WM_STATE_ABOVE, _NET_WM_STATE_STICKY`, window type `TOOLBAR`, `_NET_WM_DESKTOP` 4294967295 (all desktops). In two of three runs the list also held `_NET_WM_STATE_DEMANDS_ATTENTION`. Inferred, not traced: Mutter sets it when it maps a window without focus over the focused one, which `showInactive` does on purpose. `xwininfo`: depth 32, TrueColor visual, 220x340, first open at (1676, 836), which is 24 px in from the bottom-right corner of the primary display's work area. After `setPosition(300, 200)` and a restart, `xwininfo` reports (300, 200).

## Consequences and limits

- Two windows that change the same store within the same few milliseconds still lose one of the two changes. They converge on main's order, but the loser's edit is gone. Different stores never interfere (tested).
- The desktop app starts with empty data. It does not read the browser's `localStorage`. Import and export are out of scope.
- A window that could not read the stored data when it opened shows defaults and saves nothing until it is reopened.
- A write that waits more than 5 s for another process's lock, or meets a full disk, is not stored. The writer's window goes back to main's value, so that edit is lost, as in the same-store race above.
- Every transparent pixel of her window still takes clicks on Linux.
- Not proven by automation: that she stays visible over another app, that dragging her by the handle works through the window manager, and that a real mouse click reaches her (tests click through the DevTools protocol). These are manual checks.
- A relayed `route.changed` makes the companion play "exploring" when you move around the world. A first launch shows the welcome notification bubble in the companion too.
- The companion page is also in the web `dist/`, unlinked; it does nothing without the desktop bridge.
- Hidden test windows throttle frames, so the re-render latency is measured but not asserted.

## Phase 4c: reminders, notifications and the summon shortcut

Status: accepted. Measured 2026-12-11 on the same machine (GNOME Shell 50.1 on Wayland, XWayland, Electron 45.7.0).

### Decision

**Reminders belong to main.** A browser tab cannot fire anything once it is closed, so a renderer store could never meet "fires with every window closed". Main owns them in SQLite and fires them from the tray alone.

- **Schema 2** appends one STRICT table, `reminders (id, text, due_at, created_at, fired_at, state)`, with `state` checked to `pending`, `fired` or `done`, and an index on `(state, due_at)`. A version 1 file upgrades in place and keeps its `kv` rows (tested).
- **States.** `pending` fires into `fired`; `fired` takes Snooze (back to `pending`, due 10 minutes after the press, `fired_at` kept) or Done (`done`). The transitions are one table in `desktop/src/reminders/model.ts`; an action a state does not list is ignored, so a doubled or stale button press does nothing. Deleting is allowed only while pending. Fired and done rows are pruned 30 days after they fired; the inbox keeps its own copy.
- **Scheduler** (`desktop/src/reminders/scheduler.ts`, Electron-free). One `setTimeout` points at the soonest pending reminder and is re-armed after every change; the delay is clamped to 2^31 - 1 ms. A one-minute `setInterval` re-checks the wall clock, because timers do not count during suspend and do not see clock changes. `powerMonitor` `resume` and `unlock-screen` re-check at once. At start, main prunes, then fires everything already due: reminders missed while ORCA was not running fire once, and anything fired more than a minute after its time is titled "Late reminder, due …". A row is stored as fired before it is shown, so it fires at most once even if showing fails. Every state change is conditional on the state it was computed from (`UPDATE … WHERE id = ? AND state = ?`), and a reminder fires only if that update changed its row, so two processes on one file never fire it twice (tested with two schedulers on one file).
- **Limits in main.** Text is collapsed to one line (control characters, line breaks and runs of whitespace become one space; bidi overrides and isolates are removed; the joiners, variation selectors and tag characters that hold emoji together are kept) and must be 1 to 200 characters; the time must be an integer no more than a minute in the past and no more than 366 days ahead; at most 100 may be pending. Main answers a refusal code (`empty`, `too-long`, `bad-time`, `past`, `too-far`, `too-many`) and the page words it.
- **Firing.** `hub.announce('reminder', title, text)` puts an inbox entry on top of the inbox store's persisted list (the entry shape is shared through `src/modules/inbox/notification.ts`), folds "Received a reminder" into history and relays `notification.received` to every window on screen, so her bubble says the existing "Psst, you have a reminder." Only the category leaves main. A hidden window is not sent the line, so she never says it to nobody and then again. If no window is on screen, her line is held instead: a page asks for held lines at start and each time it comes back on screen (a hidden companion shown again does not reload), and the first to ask plays it once she has rendered (`activity.takeHeld`), stamped with the current time. She says one line however many were missed; the inbox lists each.
- **Notification.** An Electron `Notification` titled "Reminder" (or the late title), with the user's text as the body, buttons Snooze 10 min and Done, and a click that opens the world at the inbox: `world.show(route)` loads the page in a new world, or sends `orca:navigate` to an open one so it changes page without reloading. A world still loading has not subscribed yet, so the route waits for its `did-finish-load` (the page subscribes as its scripts run) and goes then. Each Notification is held until it closes, because a collected one stops emitting events. The notification is shown before `announce` writes the inbox entry, and a failing write is logged, so a database error costs the inbox entry, not the reminder. The 512 px app icon travelled as 1 MiB of raw pixels in every Notify call (measured: `image-data` 512 x 512, rowstride 2048), so it is scaled to 128 px: 128 x 128, rowstride 512, 64 KiB per call (measured in the final desktop e2e run).
- **Inbox UI.** A Reminders section in the inbox, desktop only: a text field, the presets In 10 minutes, In 1 hour and Tomorrow at 9:00 (plain buttons, each asking for the text first), a time picker whose Add at this time is the form's submit (so Enter in any field adds at the picked time, and with no time picked main answers bad-time), the pending list with delete. A second press while main is still answering the first is ignored. It follows main's `orca:reminders-changed` broadcast, so a fired or snoozed reminder updates every window.

**The summon shortcut is option C** (ADR 0001): a GNOME custom shortcut that runs `orca --toggle`, set up only after the person confirms.

- The tray's "Set up a keyboard shortcut…" opens `/shortcut` in the world. The page lists exactly what changes: one custom shortcut named "ORCA companion", the command (`<exe> --ozone-platform=x11 --toggle`, quoted for `g_shell_parse_argv`; the flag is there because a first launch needs it), the dconf path `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/orca/`, and editable keys, default `<Super><Alt>o`. Nothing is written until Create shortcut.
- `desktop/src/shell/keybinding.ts` reads `org.gnome.settings-daemon.plugins.media-keys custom-keybindings`, writes `name`, `command` and `binding` at ORCA's path, then appends the path if it is missing. Every other entry keeps its place. Removal (tray "Remove keyboard shortcut", shown once it is set up, or the page) drops only ORCA's path and resets its three keys. Both are idempotent. A list main cannot parse is never written back, and that includes a list holding an escape main does not read (`\n`, `\t`, `\u00e9`). A change that landed is reported as done even if reading it back fails, and the status read never rejects. Keys must be a GTK accelerator with a modifier other than Shift, checked in main.
- Installed app only, like Start on login: a source checkout's `process.execPath` is the bare Electron binary, which `--toggle` cannot reach. Main never calls `gsettings` there.

### Rejected alternatives

| Alternative | Why not |
|---|---|
| Reminders as a renderer store with `setTimeout` | Dies with the window, which is the one thing the feature must survive. |
| One timer per reminder | Bookkeeping on every delete and snooze, and still blind to suspend. One timer plus the periodic check covers both. |
| Electron `globalShortcut` | Reports success on Wayland even when the portal refused it (ADR 0001 section 3). |
| GlobalShortcuts portal | Needs an installed reverse-DNS `.desktop` file and a human approval (ADR 0001 manual check 6). Deferred. |
| `dconf write` | Skips the schema's type checks; `gsettings` rejects a malformed value (tested on the memory backend). |
| The next free `customN` path, as GNOME Settings picks | Removal would have to guess which entry is ORCA's. A fixed path makes setup idempotent and removal exact. |
| `<Super>o` as the default | GNOME's default for the screen rotation lock (`rotate-video-lock-static`, read with `GSETTINGS_BACKEND=memory`, so the user's settings were not read). |
| A native dialog for the confirmation | It cannot hold an editable key field. A page in the world reuses the app's styles and CSP. |
| At-least-once firing (show, then store) | A crash between the two would show it again at every start. At-most-once loses one notification only to a crash inside that gap. |

### Measurements

- **Attribution.** `dbus-monitor` on `org.freedesktop.Notifications.Notify` (only calls to the service's own bus name, and only bodies containing the test text): app name `ORCA`, hint `desktop-entry` `com.orca.app`, summary `Reminder`, body `ORCA test reminder`, actions `default`/`Show`, `0`/`Snooze 10 min`, `1`/`Done`. gnome-shell then passes a copy of each Notify on to another bus client; the watcher ignores those copies. The 3b settings (`app.setName('ORCA')`, `setDesktopName('com.orca.app.desktop')`) were enough; ADR 0001 section 5's spike had shown `Electron`.
- **The desktop takes buttons.** `GetCapabilities` returns `actions`, `body`, `body-markup`, `icon-static`, `persistence`, `sound` (gnome-shell 50.1).
- **Timing.** From a reminder's due time to the Notify call on the bus: 25 ms and 46 ms in two runs with the companion page open. The live test asserts the stored `fired_at` is within 2 s of the due time after a restart into a session with no window.
- **Live scenarios** (`e2e-desktop/reminders.spec.ts`, throwaway profile, hidden windows): a reminder added through the inbox for one to two minutes ahead, the app restarted with `--hidden` and her hidden (zero windows), the reminder fires on time with the attribution above and zero windows; a later launch shows her line and the inbox entry. A reminder due ten minutes before the start fires once, late, and not again after another restart. Snooze, Done and the click are sent to the captured Notification without showing it: Snooze lists it again ten minutes out in the open inbox, Done stores `done`, a click moves the open world to `/inbox` and opens a new world there when it was closed.
- **Shortcut.** Unit tests run install and remove on a fake dconf (append, idempotent, removal keeps the others, unreadable list untouched, bad keys refused before any write) and on the real `gsettings` with `GSETTINGS_BACKEND=memory`, which accepts every value ORCA sends and rejects a malformed list. Every desktop e2e launch sets `GSETTINGS_BACKEND=memory` too. `~/.config/dconf/user` kept its mtime and size across the unit runs. With a packaged build (`ORCA_E2E_APP=desktop/release/linux-unpacked/orca`), `e2e-desktop/shortcut.spec.ts` drives the whole flow through a fake `gsettings` first on PATH (`e2e-desktop/fake-gsettings`, state in the test's output folder, each write also checked by the real `gsettings` on the memory backend): the tray entry is enabled, the page shows the name, command and keys while main has only read, Create appends ORCA's path after two existing entries and writes name, command and binding, the tray then offers Remove, and Remove restores the two entries and resets the three keys.

### Limits

- Whether a real click on the notification or its buttons reaches ORCA on GNOME is still ADR 0001 manual check 2. The handlers are tested with the events Electron would emit. The click opens the inbox either way.
- Snooze is a fixed 10 minutes. The time picker has minute precision. A reminder is an instant: after a time-zone change it fires at the same moment, not at the same wall-clock time.
- Several reminders missed while ORCA was closed each show their own notification at start.
- The held line lives in memory: quit before any window opens and only the inbox entry remains. A hidden companion counts as not on screen until she is shown again, and then she says it.
- The inbox entry main writes is a whole-value write like any other: a window that rewrites the inbox within the same few milliseconds wins (section "Consequences and limits").
- The shortcut needs the installed app on GNOME. It does not check for clashes with other shortcuts. If the entry is removed in GNOME Settings, the tray learns it at the next start or when the page opens. In an AppImage, `process.execPath` is the temporary mount path (the same limit as Start on login). Pressing the keys on a real desktop, and the GNOME Settings view of the entry, are manual checks: by design no test writes the real settings.
- Each run of `reminders.spec.ts` shows two real notifications on the desktop, both reading "ORCA test reminder".
