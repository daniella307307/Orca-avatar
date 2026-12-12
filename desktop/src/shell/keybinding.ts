import { execFile } from 'node:child_process';
import type { ShortcutError, ShortcutResult, ShortcutStatus } from '../../../src/platform/contract';

/** GNOME's list of custom shortcuts: an array of dconf paths, one per shortcut. */
export const MEDIA_KEYS = 'org.gnome.settings-daemon.plugins.media-keys';
const LIST_KEY = 'custom-keybindings';
/** The relocatable schema each listed path holds: name, command, binding. */
export const CUSTOM_KEYBINDING = `${MEDIA_KEYS}.custom-keybinding`;
/** ORCA's one entry. A fixed path, so setting it up twice rewrites it, and removal finds it without guessing. */
export const ORCA_KEYBINDING_PATH = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/orca/';
export const SHORTCUT_NAME = 'ORCA companion';
/** `<Super>o` is GNOME's default for the screen rotation lock (`rotate-video-lock-static`, measured), so ORCA offers this. */
export const SUGGESTED_BINDING = '<Super><Alt>o';
/** A first launch needs the X11 flag too (ADR 0001); a second launch just hands `--toggle` to the running app. */
export const TOGGLE_ARGS = ['--ozone-platform=x11', '--toggle'] as const;

const ENTRY = `${CUSTOM_KEYBINDING}:${ORCA_KEYBINDING_PATH}`;
const SOURCE_CHECKOUT = 'The keyboard shortcut needs the installed app. A source checkout runs the bare Electron binary, which --toggle cannot reach.';
const NO_GNOME = 'The keyboard shortcut needs GNOME: gsettings or its media-keys schema is missing.';

/** A GVariant text string literal, as `gsettings set` parses it. */
export const gvariantString = (value: string): string => `'${value.replace(/[\\']/g, '\\$&')}'`;

const QUOTED = /\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*/y;

/**
 * The escapes `gvariantString` writes: a backslash and the two quotes. gsettings prints others for control and
 * unprintable characters (`\n`, `\t`, `\u00e9`); those give null, so ORCA never writes back a value it misread.
 */
function unescape(raw: string): string | null {
  let readable = true;
  const text = raw.replace(/\\(.)/gs, (_, c: string) => {
    if (!`\\'"`.includes(c)) readable = false;
    return c;
  });
  return readable ? text : null;
}

/** One GVariant string as `gsettings get` prints it, or null. */
export function parseGString(text: string): string | null {
  QUOTED.lastIndex = 0;
  const m = QUOTED.exec(text);
  return m && QUOTED.lastIndex === text.length ? unescape(m[1] ?? m[2] ?? '') : null;
}

/** A GVariant `as` as `gsettings get` prints it (`@as []` or `['/a/', '/b/']`), or null when it is anything else. */
export function parseStringList(text: string): string[] | null {
  const t = text.trim();
  if (t === '@as []') return [];
  if (!t.startsWith('[') || !t.endsWith(']')) return null;
  const inner = t.slice(1, -1);
  const items: string[] = [];
  let pos = 0;
  while (inner.slice(pos).trim() !== '') {
    QUOTED.lastIndex = pos;
    const m = QUOTED.exec(inner);
    const item = m && unescape(m[1] ?? m[2] ?? '');
    if (item === null) return null;
    items.push(item);
    pos = QUOTED.lastIndex;
    if (inner[pos] === ',') pos += 1;
    else if (inner.slice(pos).trim() !== '') return null;
  }
  return items;
}

export const formatStringList = (list: readonly string[]): string => (list.length === 0 ? '@as []' : `[${list.map(gvariantString).join(', ')}]`);

/** The list with ORCA's path at the end, unless it is already there. Every other entry keeps its place. */
export const withOrca = (list: readonly string[]): string[] => (list.includes(ORCA_KEYBINDING_PATH) ? [...list] : [...list, ORCA_KEYBINDING_PATH]);
export const withoutOrca = (list: readonly string[]): string[] => list.filter((p) => p !== ORCA_KEYBINDING_PATH);

/** GNOME runs the command through `g_shell_parse_argv`, which takes POSIX shell quoting. */
const shellQuote = (arg: string): string => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`);
export const toggleCommand = (execPath: string): string => [execPath, ...TOGGLE_ARGS].map(shellQuote).join(' ');

/**
 * A GTK accelerator such as `<Super><Alt>o`: modifiers, then one key name. It needs a
 * modifier other than Shift, or the shortcut would swallow ordinary typing.
 */
export function parseBinding(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  const m = /^((?:<(?:super|alt|control|ctrl|primary|shift|meta|hyper)>)+)([a-z0-9_]{1,32})$/i.exec(value);
  return m && /<(?!shift>)/i.test(m[1] ?? '') ? value : null;
}

/** Runs `gsettings` with its arguments and returns what it printed. */
export type Gsettings = (args: readonly string[]) => Promise<string>;

/** The real `gsettings`, with the environment given (tests pass `GSETTINGS_BACKEND=memory`). */
export const systemGsettings =
  (env: NodeJS.ProcessEnv): Gsettings =>
  (args) =>
    new Promise((resolve, reject) => {
      execFile('gsettings', [...args], { env, timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    });

export interface KeybindingDeps {
  readonly gsettings: Gsettings;
  readonly execPath: string;
  readonly isPackaged: boolean;
  /** Called after a read or write found ORCA's entry newly set or newly gone. */
  readonly onChange?: () => void;
}

export interface Keybinding {
  status(): Promise<ShortcutStatus>;
  /** Writes ORCA's entry with these keys and adds it to GNOME's list. Only after the person confirmed. */
  install(binding: unknown): Promise<ShortcutResult>;
  /** Takes ORCA's entry out of the list and clears it. Idempotent. */
  remove(): Promise<ShortcutResult>;
  /** Whether ORCA's entry was in GNOME's list at the last read or write. */
  isSet(): boolean;
}

/**
 * Option C of the Wayland plan (ADR 0001): a GNOME custom shortcut that runs
 * `orca --toggle`. It changes a desktop setting, so nothing here runs until the
 * person confirms in the app. GNOME keeps every custom shortcut in one list, so
 * ORCA reads it, adds or drops only its own path, and writes it back.
 */
export function createKeybinding({ gsettings, execPath, isPackaged, onChange }: KeybindingDeps): Keybinding {
  const command = toggleCommand(execPath);
  let set = false;
  const fail = (error: ShortcutError): ShortcutResult => ({ ok: false, error });

  const readList = async (): Promise<string[] | null> => parseStringList(await gsettings(['get', MEDIA_KEYS, LIST_KEY]));

  const note = (now: boolean) => {
    if (now === set) return;
    set = now;
    onChange?.();
  };

  const statusWith = (binding: string | null): ShortcutStatus => ({ available: true, name: SHORTCUT_NAME, command, path: ORCA_KEYBINDING_PATH, binding, suggested: SUGGESTED_BINDING });

  /** What GNOME holds now. Rejects when gsettings fails. */
  async function read(): Promise<ShortcutStatus> {
    const list = await readList();
    if (list === null) return { available: false, reason: 'GNOME’s list of custom shortcuts could not be read.' };
    const binding = list.includes(ORCA_KEYBINDING_PATH) ? parseGString((await gsettings(['get', ENTRY, 'binding'])).trim()) || null : null;
    note(binding !== null);
    return statusWith(binding);
  }

  /** Never rejects: main starts it without waiting, and the page shows what it says. */
  async function status(): Promise<ShortcutStatus> {
    if (!isPackaged) return { available: false, reason: SOURCE_CHECKOUT };
    try {
      return await read();
    } catch {
      return { available: false, reason: NO_GNOME };
    }
  }

  /**
   * Runs a change against a list read just before it, then reads the result back. A list ORCA cannot parse is
   * never written back. A change that landed is reported as done with the keys it wrote, even if the read-back fails.
   */
  async function change(write: (list: string[]) => Promise<void>, written: string | null): Promise<ShortcutResult> {
    if (!isPackaged) return fail('unavailable');
    try {
      const list = await readList();
      if (list === null) return fail('unreadable');
      await write(list);
    } catch (error) {
      console.error('[orca] the keyboard shortcut could not be changed', error);
      return fail('failed');
    }
    try {
      return { ok: true, status: await read() };
    } catch (error) {
      console.error('[orca] the keyboard shortcut changed, but reading it back failed', error);
      note(written !== null);
      return { ok: true, status: statusWith(written) };
    }
  }

  return {
    status,
    install(raw) {
      const binding = parseBinding(raw);
      if (binding === null) return Promise.resolve(fail('bad-binding'));
      return change(async (list) => {
        // The entry first, then the list: GNOME never sees a listed path without its command.
        await gsettings(['set', ENTRY, 'name', gvariantString(SHORTCUT_NAME)]);
        await gsettings(['set', ENTRY, 'command', gvariantString(command)]);
        await gsettings(['set', ENTRY, 'binding', gvariantString(binding)]);
        if (!list.includes(ORCA_KEYBINDING_PATH)) await gsettings(['set', MEDIA_KEYS, LIST_KEY, formatStringList(withOrca(list))]);
      }, binding);
    },
    remove: () =>
      change(async (list) => {
        if (list.includes(ORCA_KEYBINDING_PATH)) await gsettings(['set', MEDIA_KEYS, LIST_KEY, formatStringList(withoutOrca(list))]);
        for (const key of ['name', 'command', 'binding']) await gsettings(['reset', ENTRY, key]);
      }, null),
    isSet: () => set,
  };
}
