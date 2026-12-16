import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const gdbus = async (...args: string[]): Promise<string> => (await run('gdbus', ['call', '--session', ...args], { timeout: 8000 })).stdout;

/** Finds the StatusNotifier bus name owned by process `pid` (the shell's main process), or null. */
async function trayBusName(pid: number): Promise<string | null> {
  const items = await gdbus('--dest', 'org.kde.StatusNotifierWatcher', '--object-path', '/StatusNotifierWatcher', '--method', 'org.freedesktop.DBus.Properties.Get', 'org.kde.StatusNotifierWatcher', 'RegisteredStatusNotifierItems');
  const names = [...new Set([...items.matchAll(/'(:\d+\.\d+)@\/StatusNotifierItem'/g)].map((m) => m[1] as string))];
  for (const name of names) {
    // Another app's tray item can vanish between the two calls; skip it.
    const owner = await gdbus('--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.GetConnectionUnixProcessID', name).catch(() => '');
    if (Number(/uint32 (\d+)/.exec(owner)?.[1]) === pid) return name;
  }
  return null;
}

/** busctl prints each non-ASCII byte as an octal escape (`…` is `\\342\\200\\246`); this gives back the text. */
const decodeOctal = (text: string): string =>
  text.replace(/(?:\\[0-7]{3})+/g, (run) => Buffer.from(run.split('\\').filter(Boolean).map((o) => parseInt(o, 8))).toString('utf8'));

export interface TrayEntry {
  readonly id: number;
  readonly label: string;
  readonly type: 'standard' | 'separator' | 'checkmark' | 'radio';
  readonly enabled: boolean;
  readonly checked: boolean;
}

const busctl = async (...args: string[]): Promise<string> => (await run('busctl', ['--user', '--', 'call', ...args], { timeout: 8000 })).stdout;

/** Reads the tray's real D-Bus menu (the one the shell draws), so tests see what the user would. */
export async function readTrayMenu(pid: number): Promise<{ readonly bus: string; readonly entries: TrayEntry[] } | null> {
  const bus = await trayBusName(pid);
  if (bus === null) return null;
  const layout = await busctl(bus, '/com/canonical/dbusmenu', 'com.canonical.dbusmenu', 'GetLayout', 'iias', '0', '-1', '0');
  const entries: TrayEntry[] = [];
  // busctl prints `u(ia{sv}av) <revision> 0 <root props> <nChildren>`, then each item as `(ia{sv}av) <id> <nProps> "key" <sig> <value> ... <nChildren>`, a submenu's children following it.
  const items = layout.slice(layout.indexOf('(ia{sv}av)') + '(ia{sv}av)'.length);
  for (const m of items.matchAll(/\(ia\{sv\}av\) ([1-9]\d*) \d+ (.*?) \d+(?= \(ia\{sv\}av\)|\s*$)/g)) {
    const props = m[2] as string;
    const prop = (key: string, sig: string): string | undefined => new RegExp(`"${key}" ${sig} ("[^"]*"|\\S+)`).exec(props)?.[1];
    entries.push({
      id: Number(m[1]),
      label: decodeOctal((prop('label', 's') ?? '').replace(/^"|"$/g, '')),
      type: prop('type', 's') === '"separator"' ? 'separator' : prop('toggle-type', 's') === '"checkmark"' ? 'checkmark' : prop('toggle-type', 's') === '"radio"' ? 'radio' : 'standard',
      enabled: prop('enabled', 'b') !== 'false',
      checked: prop('toggle-state', 'i') === '1',
    });
  }
  return { bus, entries };
}

/** Sends the click the shell's menu item would get from the desktop. */
export async function clickTrayEntry(bus: string, id: number): Promise<void> {
  await busctl(bus, '/com/canonical/dbusmenu', 'com.canonical.dbusmenu', 'Event', 'isvu', String(id), 'clicked', 'i', '0', '0');
}
