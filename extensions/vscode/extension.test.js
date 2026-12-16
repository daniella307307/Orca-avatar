// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVscodeShare } from '../../desktop/src/context/vscodeShare';

const require = createRequire(import.meta.url);
const { activate, sendSelection } = require('./extension.js');
const { sendToOrca, socketPathFor } = require('./send.js');
const manifest = require('./package.json');

/** The part of VS Code's API the command touches, and a record of what it showed. */
function standIn({ selected = 'const a = 1;', language = 'typescript', socketPath = '' } = {}) {
  const shown = [];
  const commands = new Map();
  const asked = [];
  const vscode = {
    commands: { registerCommand: (id, run) => (commands.set(id, run), { dispose() {} }) },
    window: {
      activeTextEditor: {
        selection: { isEmpty: selected === '' },
        document: { languageId: language, fileName: '/home/me/secret/project/main.ts', uri: { fsPath: '/home/me/secret/project/main.ts' }, getText: (selection) => (selection ? selected : 'THE WHOLE FILE') },
      },
      showInformationMessage: async (m) => void shown.push(['info', m]),
      showWarningMessage: async (m) => void shown.push(['warning', m]),
    },
    workspace: {
      name: 'secret-project',
      workspaceFolders: [{ uri: { fsPath: '/home/me/secret/project' } }],
      getConfiguration: (section) => ({ get: (key) => (asked.push(`${section}.${key}`), socketPath) }),
    },
  };
  return { vscode, shown, commands, asked };
}

let root;
let share;
let on;
let paused;
let pending;
let state;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'orca-vscode-'));
  on = true;
  paused = false;
  pending = null;
  state = 'off';
  share = createVscodeShare({ dir: path.join(root, 'orca'), listening: () => on, paused: () => paused, changed: (p) => (pending = p), received: () => undefined, state: (s) => (state = s) });
});
afterEach(() => {
  share.stop();
  rmSync(root, { recursive: true, force: true });
});
const listening = async () => {
  share.sync();
  await expect.poll(() => state).toBe('listening');
};

describe('the manifest', () => {
  it('offers one command, in the palette and, with a selection, the editor menu', () => {
    expect(manifest.contributes.commands).toEqual([{ command: 'orcaSend.sendSelection', title: 'Send selection to ORCA' }]);
    expect(manifest.contributes.menus['editor/context']).toEqual([expect.objectContaining({ command: 'orcaSend.sendSelection', when: 'editorHasSelection' })]);
    expect(manifest.contributes.menus.commandPalette).toEqual([{ command: 'orcaSend.sendSelection' }]);
  });

  it('runs on this computer even in a remote window, and lets only the person’s user settings here choose the socket', () => {
    expect(manifest.extensionKind).toEqual(['ui']);
    // Application scope: a workspace, a remote or a dev container cannot set it. Machine scope would take a remote's value.
    expect(manifest.contributes.configuration.properties['orcaSend.socketPath'].scope).toBe('application');
    expect(manifest.dependencies).toBeUndefined();
  });
});

describe('where ORCA listens', () => {
  it('is under the runtime folder unless a setting says otherwise', () => {
    expect(socketPathFor({ XDG_RUNTIME_DIR: '/run/user/1000' }, '', 1000)).toBe('/run/user/1000/orca/vscode.sock');
    expect(socketPathFor({}, undefined, 1000)).toBe('/run/user/1000/orca/vscode.sock');
    expect(socketPathFor({ XDG_RUNTIME_DIR: '/run/user/1000' }, ' /tmp/x.sock ', 1000)).toBe('/tmp/x.sock');
  });

  it('is the person’s runtime folder when snapd gave a snapped VS Code its own, and the setting still wins', () => {
    expect(socketPathFor({ XDG_RUNTIME_DIR: '/run/user/1000/snap.code' }, '', 1000)).toBe('/run/user/1000/orca/vscode.sock');
    expect(socketPathFor({ XDG_RUNTIME_DIR: '/run/user/1000/snap.code-insiders/' }, undefined, 1000)).toBe('/run/user/1000/orca/vscode.sock');
    expect(socketPathFor({ XDG_RUNTIME_DIR: '/run/user/1000/snapshots' }, '', 1000)).toBe('/run/user/1000/snapshots/orca/vscode.sock');
    expect(socketPathFor({ XDG_RUNTIME_DIR: '/run/user/1000/snap.code' }, '/tmp/mine.sock', 1000)).toBe('/tmp/mine.sock');
  });
});

describe('Send selection to ORCA', () => {
  it('registers the one command', () => {
    const { vscode, commands } = standIn();
    const context = { subscriptions: [] };
    activate(context, vscode);
    expect([...commands.keys()]).toEqual(['orcaSend.sendSelection']);
    expect(context.subscriptions).toHaveLength(1);
  });

  it('sends the selected text and the language, and nothing else, to ORCA over its socket', async () => {
    await listening();
    const { vscode, shown } = standIn({ selected: 'let x = 1;\nlet y = 2;\n', socketPath: share.socketPath });
    await sendSelection(vscode);
    expect(pending).toMatchObject({ text: 'let x = 1;\nlet y = 2;\n', language: 'typescript', lines: 2 });
    expect(JSON.stringify(pending)).not.toMatch(/secret|THE WHOLE FILE|main\.ts/);
    expect(shown).toEqual([['info', expect.stringMatching(/^Sent to ORCA\. It waits in her chat until you press Send there\.$/)]]);
  });

  it('puts exactly three fields on the wire', async () => {
    const lines = [];
    const server = net.createServer((socket) => {
      socket.once('data', (d) => {
        lines.push(String(d));
        socket.end('{"ok":true}\n');
      });
    });
    const sock = path.join(root, 'plain.sock');
    await new Promise((resolve) => server.listen(sock, resolve));
    const { vscode } = standIn({ socketPath: sock });
    await sendSelection(vscode);
    server.close();
    expect(lines).toHaveLength(1);
    expect(Object.keys(JSON.parse(lines[0])).sort()).toEqual(['language', 'text', 'v']);
    expect(lines[0].endsWith('\n')).toBe(true);
  });

  it('shows ORCA’s one-line reason when it refuses, as when context is paused', async () => {
    await listening();
    paused = true;
    const { vscode, shown } = standIn({ socketPath: share.socketPath });
    await sendSelection(vscode);
    expect(shown).toEqual([['warning', expect.stringMatching(/^ORCA: ORCA’s context is paused/)]]);
    expect(pending).toBeNull();
  });

  it('says ORCA is not running when nothing listens, and when the switch is off', async () => {
    const { vscode, shown } = standIn({ socketPath: path.join(root, 'missing.sock') });
    await sendSelection(vscode);
    expect(shown).toEqual([['warning', expect.stringMatching(/ORCA is not running, or "Let VS Code send me text" is off/)]]);
    on = false;
    share.sync();
    shown.length = 0;
    await sendSelection(vscode);
    expect(shown[0][0]).toBe('warning');
  });

  it('asks for a selection instead of sending the whole file', async () => {
    await listening();
    const { vscode, shown } = standIn({ selected: '', socketPath: share.socketPath });
    await sendSelection(vscode);
    expect(shown).toEqual([['info', 'Select some text first, then send it to ORCA.']]);
    expect(pending).toBeNull();
  });

  it('reads only its own setting, and nothing about the file or workspace', async () => {
    const { vscode, asked } = standIn({ socketPath: path.join(root, 'none.sock') });
    await sendSelection(vscode);
    expect(asked).toEqual(['orcaSend.socketPath']);
  });
});

describe('sendToOrca', () => {
  it('gives up on a server that never answers', async () => {
    const server = net.createServer(() => undefined);
    const sock = path.join(root, 'silent.sock');
    await new Promise((resolve) => server.listen(sock, resolve));
    expect(await sendToOrca(sock, { text: 'x', language: 'c' }, 100)).toEqual({ ok: false, reason: 'ORCA did not answer.' });
    server.close();
  });

  it('does not trust an answer it cannot read', async () => {
    const server = net.createServer((socket) => socket.end('not json\n'));
    const sock = path.join(root, 'odd.sock');
    await new Promise((resolve) => server.listen(sock, resolve));
    expect(await sendToOrca(sock, { text: 'x', language: 'c' })).toEqual({ ok: false, reason: expect.stringMatching(/does not understand/) });
    server.close();
  });
});
