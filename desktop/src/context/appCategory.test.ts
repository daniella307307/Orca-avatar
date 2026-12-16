// @vitest-environment node
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppCategory } from '../../../src/context/model';
import { createAppCategory, parseWord, systemWatch, type ExtensionState, type Watch } from './appCategory';

function fakeWatch(initial: { present: boolean; word: AppCategory }) {
  const extension = {
    present: initial.present,
    word: initial.word,
    starts: 0,
    ends: 0,
    live: null as { say(line: string): void; exit(): void } | null,
  };
  const watch: Watch = (onLine, onEnd) => {
    extension.starts++;
    let ended = false;
    const finish = () => {
      if (!ended) {
        ended = true;
        onEnd();
      }
    };
    queueMicrotask(() => (extension.present ? onLine(extension.word) : finish()));
    extension.live = {
      say(line) {
        if (!ended) onLine(line);
      },
      exit: finish,
    };
    return {
      end() {
        if (!ended) extension.ends++;
        finish();
      },
    };
  };
  return { extension, watch };
}

it('reads one of the six words from a line, and nothing else', () => {
  expect(parseWord('code')).toBe('code');
  expect(parseWord('terminal\n')).toBe('terminal');
  for (const bad of ['Firefox', 'org.gnome.Ptyxis', 'window title with spaces', '', "('code',)", 'codex']) expect(parseWord(bad)).toBeNull();
});

describe('the reader', () => {
  let wanted: boolean;
  let states: ExtensionState[];
  let held: AppCategory[];
  beforeEach(() => {
    vi.useFakeTimers();
    wanted = true;
    states = [];
    held = [];
  });
  afterEach(() => vi.useRealTimers());

  const make = (initial: { present: boolean; word: AppCategory }) => {
    const { extension, watch } = fakeWatch(initial);
    const reader = createAppCategory({ watch, wanted: () => wanted, state: (s) => states.push(s), held: (w) => held.push(w), holdMs: 60_000, retryMs: 60_000 });
    return { extension, reader };
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('does nothing while the switch is off', async () => {
    wanted = false;
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    await settle();
    expect(extension.starts).toBe(0);
    expect(reader.state()).toBe('off');
    expect(reader.current()).toBeNull();
  });

  it('starts one watch and follows what the extension says', async () => {
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    reader.sync();
    await settle();
    expect(extension.starts).toBe(1);
    expect(reader.state()).toBe('running');
    expect(reader.current()).toBe('code');
    extension.live!.say('browser');
    expect(reader.current()).toBe('browser');
    extension.live!.say('not a word');
    expect(reader.current()).toBe('browser');
    extension.live!.say('none');
    expect(reader.current()).toBeNull();
  });

  it('reports a category only after it held, and not for a window passed through', async () => {
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    await settle();
    await vi.advanceTimersByTimeAsync(59_000);
    extension.live!.say('browser');
    await vi.advanceTimersByTimeAsync(59_000);
    expect(held).toEqual([]);
    extension.live!.say('terminal');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(held).toEqual(['terminal']);
  });

  it('never reports "none" as held', async () => {
    const { reader } = make({ present: true, word: 'none' });
    reader.sync();
    await settle();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(held).toEqual([]);
    expect(reader.state()).toBe('running');
  });

  it('ends the watch when the switch goes off or context pauses, and forgets the word', async () => {
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    await settle();
    wanted = false;
    reader.sync();
    await settle();
    expect(extension.ends).toBe(1);
    expect(reader.state()).toBe('off');
    expect(reader.current()).toBeNull();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(held).toEqual([]);
    expect(extension.starts).toBe(1);
  });

  it('ends the watch when ORCA quits', async () => {
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    await settle();
    reader.stop();
    expect(extension.ends).toBe(1);
    expect(reader.state()).toBe('off');
  });

  it('says the extension is missing, then finds it when it appears', async () => {
    const { extension, reader } = make({ present: false, word: 'code' });
    reader.sync();
    await settle();
    expect(reader.state()).toBe('missing');
    expect(extension.starts).toBe(1);
    extension.present = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reader.state()).toBe('running');
    expect(reader.current()).toBe('code');
    expect(states).toEqual(['missing', 'running']);
  });

  it('looks again at once when asked to sync, as when the computer wakes', async () => {
    const { extension, reader } = make({ present: false, word: 'other' });
    reader.sync();
    await settle();
    extension.present = true;
    reader.sync();
    await settle();
    expect(reader.state()).toBe('running');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(extension.starts).toBe(2);
  });

  it('turns missing when the watch ends by itself, and recovers', async () => {
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    await settle();
    extension.live!.exit();
    expect(reader.state()).toBe('missing');
    expect(reader.current()).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reader.state()).toBe('running');
    expect(reader.current()).toBe('code');
  });

  it('drops a word that arrives after the switch went off', async () => {
    const { extension, reader } = make({ present: true, word: 'code' });
    reader.sync();
    wanted = false;
    reader.sync();
    await settle();
    expect(reader.state()).toBe('off');
    expect(reader.current()).toBeNull();
    expect(extension.ends).toBe(1);
  });
});

describe('the watch process', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'orca-watch-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads from a stdin that only ORCA holds, so it runs until ORCA ends the watch and then stops', async () => {
    const log = path.join(dir, 'log');
    writeFileSync(
      path.join(dir, 'gjs'),
      ["#!/usr/bin/env node", "process.stdout.write('code\\n');", "process.stdin.on('end', () => { require('node:fs').appendFileSync(process.env.FAKE_LOG, 'stopped\\n'); process.exit(0); });", 'process.stdin.resume();'].join('\n'),
      { mode: 0o755 },
    );
    const lines: string[] = [];
    let ended = false;
    const watcher = systemWatch({ ...process.env, PATH: `${dir}:${process.env['PATH']}`, FAKE_LOG: log })((line) => lines.push(line), () => (ended = true));
    await expect.poll(() => lines).toEqual(['code']);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(existsSync(log)).toBe(false);
    watcher.end();
    await expect.poll(() => ended).toBe(true);
    expect(readFileSync(log, 'utf8')).toBe('stopped\n');
  });

  it('ends at once, and quietly, when gjs is not there', async () => {
    let ended = false;
    const watcher = systemWatch({ ...process.env, PATH: dir })(() => undefined, () => (ended = true));
    await expect.poll(() => ended).toBe(true);
    watcher.end();
  });
});

const hasPrivateBus = ['gjs', 'dbus-run-session'].every((command) => spawnSync('sh', ['-c', `command -v ${command}`]).status === 0);

const DRIVER = `import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const { AppCategoryService } = await import(ARGV[0]);
const words = ['terminal', 'browser', 'documents', 'code'];
let i = 0;
const service = new AppCategoryService({ start: () => (print('start'), 'code'), stop: () => print('stop'), leaseSeconds: Number(ARGV[1]) });
service.own();
Gio.bus_watch_name(Gio.BusType.SESSION, 'com.orca.app.AppCategory', Gio.BusNameWatcherFlags.NONE, () => print('owned'), null);
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => (service.emit(words[i++ % words.length]), GLib.SOURCE_CONTINUE));
new GLib.MainLoop(null, false).run();
`;
const LEASE_SECONDS = 2;
const SERVICE = pathToFileURL(path.resolve(import.meta.dirname, '../../../extensions/gnome-shell/orca-app-category@orca.app/service.js')).href;

describe.skipIf(!hasPrivateBus)('the watch against the real extension service, on a private bus', () => {
  let dir: string;
  let bus: ChildProcess;
  let env: NodeJS.ProcessEnv;
  let service: ChildProcess;
  let said: string[];

  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'orca-bus-'));
    writeFileSync(path.join(dir, 'driver.js'), DRIVER);
    // The bus lives until this test closes the shell's stdin.
    bus = spawn('dbus-run-session', ['--', 'sh', '-c', 'echo "$DBUS_SESSION_BUS_ADDRESS"; exec cat > /dev/null'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const address = await new Promise<string>((resolve) => createInterface({ input: bus.stdout! }).once('line', resolve));
    // Local files only: otherwise gjs starts gvfs on the private bus, and gvfs reaches for the real session's mount.
    env = { ...process.env, DBUS_SESSION_BUS_ADDRESS: address, GIO_USE_VFS: 'local' };
    said = [];
    service = spawn('gjs', ['-m', path.join(dir, 'driver.js'), SERVICE, String(LEASE_SECONDS)], { env, stdio: ['ignore', 'pipe', 'ignore'] });
    createInterface({ input: service.stdout! }).on('line', (line) => said.push(line));
    for (const until = Date.now() + 10_000; !said.includes('owned'); await new Promise((resolve) => setTimeout(resolve, 50))) {
      if (Date.now() > until) throw new Error('the extension service never owned its name');
    }
  }, 20_000);
  afterAll(() => {
    service?.kill();
    bus?.stdin?.end();
    rmSync(dir, { recursive: true, force: true });
  });

  it('follows the words through renewals, and tells the extension to stop when the watch ends', async () => {
    let wanted = true;
    const reader = createAppCategory({ watch: systemWatch(env, LEASE_SECONDS / 2), wanted: () => wanted, state: () => undefined, held: () => undefined });
    try {
      reader.sync();
      await expect.poll(() => reader.state(), { timeout: 10_000 }).toBe('running');
      const seen = new Set<string | null>();
      const until = Date.now() + 4000;
      while (Date.now() < until) {
        seen.add(reader.current());
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(seen.size).toBeGreaterThanOrEqual(3);
      expect(said.filter((line) => line === 'stop')).toEqual([]);
      wanted = false;
      reader.sync();
      await expect.poll(() => said, { timeout: 5000 }).toContain('stop');
    } finally {
      reader.stop();
    }
  }, 30_000);
});
