import { chmodSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { countLines, SHARE_TEXT_MAX, type Share } from '../../../src/context/share';

export const SOCKET_NAME = 'vscode.sock';

/**
 * Where the socket's folder is: `$XDG_RUNTIME_DIR/orca`, the per-user folder only that person can open, which the VS Code extension finds the same way.
 * `ORCA_E2E_SHARE_DIR` moves it for the e2e, which must not touch the session's real runtime folder.
 */
export function shareDir(env: NodeJS.ProcessEnv, uid: number): string {
  const override = env['ORCA_E2E_SHARE_DIR'];
  return override !== undefined && override !== '' ? override : path.join(env['XDG_RUNTIME_DIR'] || `/run/user/${uid}`, 'orca');
}

export type ShareState = 'off' | 'listening' | 'failed';

export type ShareParse = { readonly ok: true; readonly text: string; readonly language: string } | { readonly ok: false; readonly reason: string };

const BAD = 'ORCA did not understand that message.';

/** One line of the protocol: `{ "v": 1, "text": ..., "language": ... }` and nothing else. Parsed here because the sender is another program. */
export function parseShareRequest(line: string): ShareParse {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return { ok: false, reason: BAD };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, reason: BAD };
  const r = value as Record<string, unknown>;
  if (Object.keys(r).some((k) => k !== 'v' && k !== 'text' && k !== 'language')) return { ok: false, reason: BAD };
  if (r['v'] !== 1) return { ok: false, reason: 'This ORCA does not understand that version of the message.' };
  const { text, language } = r;
  if (typeof text !== 'string' || typeof language !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9+#._-]{0,39}$/.test(language)) return { ok: false, reason: BAD };
  if (text.trim() === '') return { ok: false, reason: 'There was no text to send.' };
  if (text.length > SHARE_TEXT_MAX) return { ok: false, reason: `That is over ${SHARE_TEXT_MAX.toLocaleString('en-US')} characters. Select less.` };
  return { ok: true, text, language };
}

const PAUSED = 'ORCA’s context is paused, so it is not taking text from VS Code.';
/** A JSON string can spend six characters on one, and the line holds the envelope too. */
const MAX_LINE = SHARE_TEXT_MAX * 6 + 200;
const DEADLINE_MS = 5000;
const MAX_OPEN_SENDERS = 4;
const BUSY = 'ORCA is reading from other senders. Try again in a moment.';

export interface VscodeShareDeps {
  /** Where the socket lives: a directory only the person can open. Created if missing. */
  readonly dir: string;
  /** The level 2 switch. The socket exists only while this is true. */
  readonly listening: () => boolean;
  readonly paused: () => boolean;
  /** The waiting share changed: a new one replaced it, or it was sent, discarded or dropped. */
  readonly changed: (pending: Share | null) => void;
  /** A share was accepted. Main logs that it happened, with no content, and shows her. */
  readonly received: (share: Share) => void;
  readonly state: (state: ShareState) => void;
  readonly deadlineMs?: number;
}

export interface VscodeShare {
  readonly socketPath: string;
  pending(): Share | null;
  /** Takes the waiting share if it is still the one the person saw, for sending. */
  take(id: number): Share | null;
  discard(id: number): void;
  /** Puts a share back to waiting when the message it went with could not be answered, unless a newer one came meanwhile or sharing has stopped. */
  restore(share: Share): void;
  /** Looks again at the switch and the pause: opens or closes the socket, and drops a waiting share that may no longer wait. */
  sync(): void;
  stop(): void;
}

/**
 * ORCA's side of "Send selection to ORCA". It listens on a Unix socket only while the switch is on, answers one JSON line with one
 * JSON line, and keeps at most one share, in memory, until the person sends or discards it. Nothing here talks to Claude.
 */
export function createVscodeShare({ dir, listening, paused, changed, received, state: report, deadlineMs = DEADLINE_MS }: VscodeShareDeps): VscodeShare {
  const socketPath = path.join(dir, SOCKET_NAME);
  let server: net.Server | null = null;
  const open = new Set<net.Socket>();
  let state: ShareState = 'off';
  let pending: Share | null = null;
  let seq = 0;

  const setState = (next: ShareState) => {
    if (next === state) return;
    state = next;
    report(state);
  };
  const setPending = (next: Share | null) => {
    if (next === pending) return;
    pending = next;
    changed(pending);
  };

  function answer(line: string): { ok: true } | { ok: false; reason: string } {
    if (paused()) return { ok: false, reason: PAUSED };
    const parsed = parseShareRequest(line);
    if (!parsed.ok) return parsed;
    const share: Share = { id: ++seq, language: parsed.language, lines: countLines(parsed.text), text: parsed.text };
    setPending(share);
    received(share);
    return { ok: true };
  }

  function onConnection(socket: net.Socket) {
    socket.on('error', () => undefined);
    if (open.size >= MAX_OPEN_SENDERS) {
      socket.end(`${JSON.stringify({ ok: false, reason: BUSY })}\n`, () => socket.destroy());
      return;
    }
    open.add(socket);
    const deadline = setTimeout(() => socket.destroy(), deadlineMs);
    socket.on('close', () => {
      clearTimeout(deadline);
      open.delete(socket);
    });
    socket.setEncoding('utf8');
    let buffered = '';
    let done = false;
    const reply = (body: object) => {
      done = true;
      socket.end(`${JSON.stringify(body)}\n`);
    };
    socket.on('data', (chunk: string) => {
      if (done) return;
      buffered += chunk;
      const end = buffered.indexOf('\n');
      if (end !== -1) reply(answer(buffered.slice(0, end)));
      else if (buffered.length > MAX_LINE) reply({ ok: false, reason: `That is over ${SHARE_TEXT_MAX.toLocaleString('en-US')} characters. Select less.` });
    });
  }

  /** The directory is the person's alone: owned by them, mode 0700. Anything else is not trusted. */
  function secureDir() {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const info = lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid?.()) throw new Error(`${dir} is not a folder of yours`);
    chmodSync(dir, 0o700);
  }

  function listen() {
    if (server) return;
    try {
      secureDir();
      rmSync(socketPath, { force: true });
    } catch (error) {
      console.error('[orca] the VS Code socket folder is not usable', error);
      return setState('failed');
    }
    const next = net.createServer(onConnection);
    server = next;
    next.on('error', (error) => {
      console.error('[orca] the VS Code socket failed', error);
      if (server === next) close();
      setState('failed');
    });
    next.listen(socketPath, () => {
      try {
        chmodSync(socketPath, 0o600);
      } catch {
        // The folder already keeps everyone else out.
      }
      if (server === next) setState('listening');
    });
  }

  function close() {
    const closing = server;
    server = null;
    for (const socket of open) socket.destroy();
    closing?.close();
    try {
      rmSync(socketPath, { force: true });
    } catch {
      // Nothing of ours is there to remove.
    }
  }

  function sync() {
    if (listening()) listen();
    else {
      close();
      setState('off');
    }
    // Text handed over under a switch or a pause that has since changed is not kept waiting.
    if (!listening() || paused()) setPending(null);
  }

  return {
    socketPath,
    pending: () => pending,
    take(id) {
      const share = pending?.id === id ? pending : null;
      if (share) setPending(null);
      return share;
    },
    discard(id) {
      if (pending?.id === id) setPending(null);
    },
    restore(share) {
      if (pending === null && listening() && !paused()) setPending(share);
    },
    sync,
    stop() {
      close();
      pending = null;
    },
  };
}
