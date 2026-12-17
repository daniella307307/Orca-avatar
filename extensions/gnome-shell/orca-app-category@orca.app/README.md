# ORCA app category (GNOME Shell extension)

An optional extension for ORCA's "Level 1: App category" switch. It is source for you to read and install yourself. ORCA never installs, enables or configures it.

## What it does

When ORCA asks, it tells ORCA one word for the app that has focus: `code`, `terminal`, `browser`, `documents`, `other`, or `none` when no app has focus. It decides from two things only: the app's id (such as `org.gnome.Ptyxis.desktop`) and the `Categories` line of that app's desktop file. It never reads a window title, anything inside a window, the clipboard, keystrokes or the screen. The app id itself never leaves the extension; only the word does.

When ORCA itself has focus, the word does not change, so chatting with her keeps the last category.

ORCA sends the word to Claude, or to OpenRouter if you chose it, as one line of the note that goes with each message you send her. That note is saved with the conversation and deleted with it, so words already in a chat's notes still go with that chat's later messages after you turn the switch off, until a new chat starts. A word that stays for a minute also joins ORCA's context log, which keeps the last 20 context events until you press Clear on the Privacy page. ORCA's Privacy page says the same.

## What it exposes, and to whom

On your session bus it owns the name `com.orca.app.AppCategory` with one object, `/com/orca/app/AppCategory`, and the interface of the same name:

- `Start() -> s` starts or renews the caller's lease and returns the current word.
- `Stop()` ends the caller's lease.
- `Changed(s)` is a signal with the new word, sent only to callers that hold a lease.

It watches nothing until a program calls `Start`, and stops watching when the last lease ends. A lease lasts 90 seconds from the caller's last `Start`. ORCA renews its lease every 30 seconds and ends it with `Stop` when its switch goes off, context pauses, or ORCA quits or is killed. A caller that stops renewing without `Stop` loses its lease when the 90 seconds run out. One caller's `Stop`, or a lease that ran out, ends only that caller's lease.

**While the extension is enabled, any program you run outside a sandbox can call `Start` and get the same word, whether or not ORCA is running.** The session bus is open to your own programs, and this extension cannot tell them from ORCA. A program that only subscribes to `Changed` gets nothing, because the word goes only to lease holders. A bus monitor such as `dbus-monitor` sees every message on the bus, the word included, and any program you run can be one; that adds no one new, since the same programs can call `Start`. Apps in a Flatpak or Snap sandbox cannot reach it, unless their sandbox gives them a way out, such as your whole session bus. The word is all any of them get. To stop that entirely, turn the extension off in GNOME's Extensions app.

## Review it

It is about 150 lines in four files, written to be read in a few minutes:

- `category.js` turns an app id and its categories into a word, and imports nothing.
- `service.js` owns the bus name and the object. It imports only `Gio` and `GLib`.
- `extension.js` watches which app has focus.
- `metadata.json` claims GNOME Shell 50.

Searching the three code files for a window title, the clipboard, a screenshot, a file read or a new process should find nothing. It looks for the calls, so the comments that say a title is never read do not turn up:

    grep -niE "get_title|[.'\"]title|clipboard|subprocess|spawn|read_|_contents|screenshot" category.js extension.js service.js

## Install

You need GNOME Shell 50. From this folder:

    gnome-extensions pack --extra-source=category.js --extra-source=service.js
    gnome-extensions install orca-app-category@orca.app.shell-extension.zip

Log out and back in (Wayland does not load a new extension in a running session), then:

    gnome-extensions enable orca-app-category@orca.app

Then turn on "Tell her the kind of app I am in" on ORCA's Privacy page, which says whether the extension is running.

## Remove

    gnome-extensions disable orca-app-category@orca.app
    gnome-extensions uninstall orca-app-category@orca.app

It keeps no files and no settings.
