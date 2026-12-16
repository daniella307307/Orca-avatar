// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Share } from '../../../src/context/share';
import { createVscodeShare, parseShareRequest, type ShareState, type VscodeShare } from './vscodeShare';

let root: string;
let dir: string;
let on: boolean;
let paused: boolean;
let pending: (Share | null)[];
let received: Share[];
let states: ShareState[];
let share: VscodeShare;

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'orca-share-'));
  dir = path.join(root, 'orca');
  on = true;
  paused = false;
  pending = [];
  received = [];
  states = [];
  share = createVscodeShare({ dir, listening: () => on, paused: () => paused, changed: (p) => pending.push(p), received: (s) => received.push(s), state: (s) => states.push(s) });
});
afterEach(() => {
  vi.restoreAllMocks();
  share.stop();
  rmSync(root, { recursive: true, force: true });
});

/** One line in, one line out, as the VS Code extension does it. */
const send = (line: string, socketPath = share.socketPath): Promise<string> =>
  new Promise((resolve, reject) => {
    const socket = net.connect(socketPath);
    let reply = '';
    socket.setEncoding('utf8');
    socket.on('data', (d: string) => (reply += d));
    socket.on('end', () => resolve(reply));
    socket.on('error', reject);
    socket.on('connect', () => socket.write(`${line}\n`));
  });
const request = (extra: object = {}) => JSON.stringify({ v: 1, text: 'const a = 1;\nconst b = 2;\n', language: 'typescript', ...extra });
const opened = async () => {
  share.sync();
  await expect.poll(() => states.at(-1)).toBe('listening');
};

describe('parseShareRequest', () => {
  it('takes the three fields of version 1', () => {
    expect(parseShareRequest(request())).toEqual({ ok: true, text: 'const a = 1;\nconst b = 2;\n', language: 'typescript' });
  });

  it.each([
    ['bad JSON', '{"v":1,'],
    ['an array', '[]'],
    ['an unknown field', request({ path: '/home/me/secret.ts' })],
    ['a missing language', JSON.stringify({ v: 1, text: 'x' })],
    ['a text that is not a string', request({ text: 5 })],
    ['a language that is not an id', request({ language: 'type script; rm' })],
    ['a version it does not know', request({ v: 2 })],
    ['no text', request({ text: '  \n ' })],
    ['too much text', request({ text: 'x'.repeat(20_001) })],
  ])('refuses %s with a reason', (_what, line) => {
    const parsed = parseShareRequest(line);
    expect(parsed.ok).toBe(false);
    expect(parsed).toHaveProperty('reason', expect.stringMatching(/\S{3}.*[.]$/));
  });

  it('takes exactly 20,000 characters', () => {
    expect(parseShareRequest(request({ text: 'x'.repeat(20_000) })).ok).toBe(true);
  });
});

describe('the socket', () => {
  it('exists only while the switch is on', async () => {
    await expect(send(request())).rejects.toMatchObject({ code: 'ENOENT' });
    await opened();
    expect(JSON.parse(await send(request()))).toEqual({ ok: true });
    on = false;
    share.sync();
    await expect(send(request())).rejects.toMatchObject({ code: expect.stringMatching(/ENOENT|ECONNREFUSED/) });
    expect(states).toEqual(['listening', 'off']);
  });

  it('keeps its folder to the person alone, even when the folder already existed with looser rights', async () => {
    mkdirSync(dir, { mode: 0o755 });
    await opened();
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(share.socketPath).mode & 0o077).toBe(0);
  });

  it('replaces a socket file left by a crashed run', async () => {
    mkdirSync(dir, { mode: 0o700 });
    writeFileSync(share.socketPath, '');
    await opened();
    expect(JSON.parse(await send(request()))).toEqual({ ok: true });
  });

  it('reports a folder it cannot use as failed, and does not listen', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    writeFileSync(dir, 'a file in the way');
    share.sync();
    expect(states).toEqual(['failed']);
  });

  it('accepts a share, counts its lines, and holds it as the one waiting', async () => {
    await opened();
    expect(JSON.parse(await send(request()))).toEqual({ ok: true });
    expect(share.pending()).toMatchObject({ language: 'typescript', lines: 2, text: 'const a = 1;\nconst b = 2;\n' });
    expect(received).toHaveLength(1);
    expect(pending.at(-1)).toBe(share.pending());
  });

  it('answers each bad message with ok false and a reason, and keeps nothing', async () => {
    await opened();
    for (const line of ['nope', request({ extra: 1 }), request({ text: 'x'.repeat(20_001) })]) {
      const reply = JSON.parse(await send(line)) as { ok: boolean; reason: string };
      expect(reply.ok).toBe(false);
      expect(reply.reason.length).toBeGreaterThan(5);
    }
    expect(share.pending()).toBeNull();
    expect(received).toEqual([]);
  });

  it('refuses a line that never ends instead of reading without limit', async () => {
    await opened();
    const reply = await new Promise<string>((resolve) => {
      const socket = net.connect(share.socketPath);
      let said = '';
      socket.setEncoding('utf8');
      socket.on('data', (d: string) => (said += d));
      socket.on('close', () => resolve(said));
      socket.on('error', () => resolve(said));
      socket.on('connect', () => socket.write('x'.repeat(200_000)));
    });
    expect(JSON.parse(reply)).toMatchObject({ ok: false });
  });

  it('closes a connection at a fixed deadline from when it opened, however steadily the sender keeps writing', async () => {
    share.stop();
    share = createVscodeShare({ dir, listening: () => on, paused: () => paused, changed: (p) => pending.push(p), received: (s) => received.push(s), state: (s) => states.push(s), deadlineMs: 400 });
    await opened();
    const opening = Date.now();
    const socket = net.connect(share.socketPath);
    socket.on('error', () => undefined);
    const trickle = setInterval(() => socket.write('x'), 100);
    const closed = await Promise.race([new Promise<number>((resolve) => socket.on('close', () => resolve(Date.now() - opening))), new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))]);
    clearInterval(trickle);
    socket.destroy();
    expect(closed).not.toBeNull();
    expect(closed!).toBeLessThan(1500);
  });

  it('reads from at most four senders at once, and refuses a fifth at once with a reason', async () => {
    await opened();
    const idle = await Promise.all(
      Array.from({ length: 4 }, () => new Promise<net.Socket>((resolve) => {
        const socket = net.connect(share.socketPath, () => resolve(socket));
        socket.on('error', () => undefined);
      })),
    );
    const asked = Date.now();
    expect(JSON.parse(await send(request()))).toEqual({ ok: false, reason: expect.stringMatching(/other senders/) });
    expect(Date.now() - asked).toBeLessThan(1000);
    expect(share.pending()).toBeNull();
    for (const socket of idle) socket.destroy();
    await expect.poll(async () => (JSON.parse(await send(request())) as { ok: boolean }).ok).toBe(true);
  });

  it('refuses everything while context is paused, with the reason, and takes it again after', async () => {
    await opened();
    paused = true;
    expect(JSON.parse(await send(request()))).toEqual({ ok: false, reason: expect.stringMatching(/paused/) });
    expect(JSON.parse(await send('garbage'))).toEqual({ ok: false, reason: expect.stringMatching(/paused/) });
    expect(share.pending()).toBeNull();
    paused = false;
    expect(JSON.parse(await send(request()))).toEqual({ ok: true });
  });
});

describe('the waiting share', () => {
  it('is replaced by a newer one, so nothing piles up', async () => {
    await opened();
    await send(request({ text: 'first' }));
    const first = share.pending()!;
    await send(request({ text: 'second' }));
    expect(share.pending()).toMatchObject({ text: 'second' });
    expect(share.pending()!.id).not.toBe(first.id);
    expect(share.take(first.id)).toBeNull();
  });

  it('is taken once, by the id the person saw', async () => {
    await opened();
    await send(request());
    const { id } = share.pending()!;
    expect(share.take(id)).toMatchObject({ id });
    expect(share.pending()).toBeNull();
    expect(share.take(id)).toBeNull();
  });

  it('leaves nothing once discarded, and a stale discard changes nothing', async () => {
    await opened();
    await send(request());
    const { id } = share.pending()!;
    share.discard(id + 1);
    expect(share.pending()).not.toBeNull();
    share.discard(id);
    expect(share.pending()).toBeNull();
    expect(pending.at(-1)).toBeNull();
  });

  it('is dropped when context is paused or the switch goes off', async () => {
    await opened();
    await send(request());
    paused = true;
    share.sync();
    expect(share.pending()).toBeNull();
    paused = false;
    await send(request());
    on = false;
    share.sync();
    expect(share.pending()).toBeNull();
  });
});
