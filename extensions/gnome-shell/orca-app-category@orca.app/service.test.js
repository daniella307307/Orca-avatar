// @vitest-environment node
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

const hasPrivateBus = ['gjs', 'dbus-run-session'].every((command) => spawnSync('sh', ['-c', `command -v ${command}`]).status === 0);

// After each step every connection pings the service, so any signal sent before the step has arrived when it answers.
const PROBE = `import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const { AppCategoryService } = await import(ARGV[0]);
const NAME = 'com.orca.app.AppCategory';
const PATH = '/com/orca/app/AppCategory';
const got = { listener: [], a: [], b: [], c: [], watching: [] };
const service = new AppCategoryService({ start: () => (got.watching.push('start'), 'code'), stop: () => got.watching.push('stop'), leaseSeconds: 2 });
const owned = new Promise((resolve) => Gio.bus_watch_name(Gio.BusType.SESSION, NAME, Gio.BusNameWatcherFlags.NONE, () => resolve(), null));
service.own();
await owned;
const address = GLib.getenv('DBUS_SESSION_BUS_ADDRESS');
const connect = (who) => {
  const connection = Gio.DBusConnection.new_for_address_sync(address, Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
  connection.signal_subscribe(NAME, NAME, 'Changed', PATH, null, Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _n, parameters) => got[who].push(parameters.deepUnpack()[0]));
  return connection;
};
const call = (connection, path, iface, method) => new Promise((resolve, reject) =>
  connection.call(NAME, path, iface, method, null, null, Gio.DBusCallFlags.NONE, 5000, null, (c, result) => { try { resolve(c.call_finish(result)); } catch (error) { reject(error); } }));
const ask = (connection, method) => call(connection, PATH, NAME, method);
const sleep = (ms) => new Promise((resolve) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (resolve(), GLib.SOURCE_REMOVE)));
const [listener, a, b, c] = ['listener', 'a', 'b', 'c'].map(connect);
const delivered = () => Promise.all([listener, a, b, c].map((connection) => call(connection, '/', 'org.freedesktop.DBus.Peer', 'Ping')));

await Promise.all([a, b, c].map((connection) => ask(connection, 'Start')));
service.emit('terminal');
await delivered();
await ask(b, 'Stop');
service.emit('browser');
await delivered();
for (let i = 0; i < 9; i++) {
  await ask(a, 'Start');
  await sleep(400);
}
service.emit('documents');
await delivered();
await ask(a, 'Stop');
service.emit('other');
await delivered();
got.watchedUntil = [...got.watching];
await ask(c, 'Start');
service.destroy();
await sleep(300);
got.ownedAfterDestroy = await new Promise((resolve) => listener.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'NameHasOwner', new GLib.Variant('(s)', [NAME]), null, Gio.DBusCallFlags.NONE, 5000, null, (connection, result) => resolve(connection.call_finish(result).deepUnpack()[0])));
print(JSON.stringify(got));
`;
const SERVICE = pathToFileURL(path.join(import.meta.dirname, 'service.js')).href;

describe.skipIf(!hasPrivateBus)('the bus service, under plain gjs on a private bus', () => {
  let got;
  beforeAll(async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-service-'));
    try {
      writeFileSync(path.join(dir, 'probe.js'), PROBE);
      // Local files only: otherwise gjs starts gvfs on the private bus, and gvfs reaches for the real session's mount.
      const { stdout } = await promisify(execFile)('dbus-run-session', ['--', 'gjs', '-m', path.join(dir, 'probe.js'), SERVICE], { env: { ...process.env, GIO_USE_VFS: 'local' }, timeout: 30_000 });
      got = JSON.parse(stdout.trim().split('\n').at(-1));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 40_000);

  it('sends Changed to no one who did not call Start, so subscribing alone gets nothing', () => {
    expect(got.listener).toEqual([]);
  });

  it('sends each caller the words only while its own lease lasts: another caller’s Stop or lapse does not end it', () => {
    expect(got.b).toEqual(['terminal']);
    expect(got.c).toEqual(['terminal', 'browser']);
    expect(got.a).toEqual(['terminal', 'browser', 'documents']);
  });

  it('watches the focused app from the first lease until the last one ends', () => {
    expect(got.watchedUntil).toEqual(['start', 'stop']);
  });

  it('ends every lease and gives up its name when the extension is disabled', () => {
    expect(got.watching).toEqual(['start', 'stop', 'start', 'stop']);
    expect(got.ownedAfterDestroy).toBe(false);
  });
});
