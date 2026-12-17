# Send selection to ORCA (VS Code extension)

An optional extension for ORCA's "Level 2: Things you hand her" switch. It is source for you to read and install yourself. ORCA never installs it.

## What it does

It adds one command, **Send selection to ORCA**, to the command palette and, when text is selected, to the editor's right-click menu. It sends:

- the text you have selected, and
- the editor's language id, such as `typescript`.

It sends nothing else: no file name, path, folder, workspace, other file or setting of yours. It does nothing until you run the command, and it never watches what you type or select.

## Where it goes

To ORCA, on this computer, over a Unix socket at `$XDG_RUNTIME_DIR/orca/vscode.sock` (a folder only your user can open). It goes nowhere else, and this extension makes no network connection.

A VS Code installed as a Snap works as it is. Its snap is classic, so current snapd leaves it your runtime folder. Older snapd gave it its own, `/run/user/<uid>/snap.code`, and then the extension looks in the parent of that, which is where ORCA listens.

A VS Code installed as a Flatpak cannot see that folder until you let it. If you want to, run this yourself once, then restart VS Code:

    flatpak override --user --filesystem=xdg-run/orca com.visualstudio.code

Flatpak shares the folder only if it exists when VS Code starts, and ORCA makes it the first time the VS Code switch is on after you log in. So turn the switch on before you open VS Code. If VS Code says ORCA is not running while the switch is on, restart VS Code.

To take it back, run the same command with `--nofilesystem` in place of `--filesystem`.

ORCA listens there only while "Let VS Code send me text" is on, on its Privacy page, and it refuses everything while its context is paused. If ORCA refuses, or is not running, this extension shows ORCA's one-line reason in a VS Code message.

ORCA shows what you sent above its chat input, as "From VS Code: 12 lines of TypeScript", with a preview, **Send** and **Discard**. **Nothing goes to Claude, or to OpenRouter if you chose it, until you press Send there.**

You can point the extension at another socket with the setting `orcaSend.socketPath`. Only your user settings on this computer can change it: not a workspace's settings, a remote window's or a dev container's. The extension always runs on this computer, even in a remote window (SSH, WSL, a dev container), because ORCA's socket is here.

## Review it

It is two small files and a manifest, with no dependencies:

- `send.js` opens the socket, writes one JSON line `{"v":1,"text":...,"language":...}` and reads one line back.
- `extension.js` reads the selection and the language id, and shows the result.
- `package.json` declares the command, its menus and the one setting.

You can check that it reads nothing else:

    grep -nE "fileName|uri|fsPath|workspaceFolders|clipboard|env\." extension.js send.js

Only one line should turn up: `env.XDG_RUNTIME_DIR` in `send.js`, for the socket folder.

## Install, without downloading anything

From a terminal, in this folder, to try it for one VS Code window:

    code --extensionDevelopmentPath="$PWD"

To keep it, in VS Code open the command palette and run **Developer: Install Extension from Location...**, then choose this folder. Reload the window when VS Code asks.

## Remove

Open the Extensions view, find "Send selection to ORCA", and choose Uninstall. If you installed from a location, it can also be deleted from `~/.vscode/extensions`.

## Status

ORCA's tests run this command against a stand-in for VS Code's API and a real socket. It has not been run inside VS Code itself, so neither the remote window behavior nor the setting's user-only scope has been seen there, and neither the Snap folder nor the Flatpak override has been tried.
