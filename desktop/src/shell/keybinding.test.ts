// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import {
  CUSTOM_KEYBINDING,
  createKeybinding,
  formatStringList,
  MEDIA_KEYS,
  ORCA_KEYBINDING_PATH,
  parseBinding,
  parseGString,
  parseStringList,
  systemGsettings,
  toggleCommand,
  type Gsettings,
} from './keybinding';

const ORCA_ENTRY = `${CUSTOM_KEYBINDING}:${ORCA_KEYBINDING_PATH}`;
const mine = (n: number) => `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom${n}/`;

/**
 * A stand-in for gsettings over an in-memory dconf: `get` prints GVariant text, `set` stores
 * the text it is given (after checking it parses, as gsettings would), `reset` clears a key.
 * It never touches the real settings.
 */
function fakeDconf(list: string[] = [mine(0), mine(1)]) {
  const values = new Map<string, string>([[`${MEDIA_KEYS} custom-keybindings`, formatStringList(list)]]);
  const writes: string[][] = [];
  const gsettings: Gsettings = async ([verb, schema, key, value]) => {
    const id = `${schema} ${key}`;
    if (verb === 'get') return `${values.get(id) ?? (key === 'custom-keybindings' ? '@as []' : "''")}\n`;
    writes.push([verb as string, schema as string, key as string, ...(value === undefined ? [] : [value])]);
    if (verb === 'reset') values.delete(id);
    else if (verb === 'set') {
      const parsed = key === 'custom-keybindings' ? parseStringList(value ?? '') : parseGString(value ?? '');
      if (parsed === null) throw new Error(`gsettings: could not parse ${value}`);
      values.set(id, value as string);
    } else throw new Error(`unexpected verb ${verb}`);
    return '';
  };
  return {
    gsettings,
    writes,
    list: () => parseStringList(values.get(`${MEDIA_KEYS} custom-keybindings`) ?? '@as []'),
    entry: (key: string) => parseGString(values.get(`${ORCA_ENTRY} ${key}`) ?? "''"),
    setRaw: (key: string, text: string) => values.set(`${MEDIA_KEYS} ${key}`, text),
  };
}

const installed = (exec = '/opt/ORCA/orca') => {
  const dconf = fakeDconf();
  const onChange = vi.fn();
  return { dconf, onChange, keybinding: createKeybinding({ gsettings: dconf.gsettings, execPath: exec, isPackaged: true, onChange }) };
};

describe('editing GNOME’s list of custom shortcuts', () => {
  it('appends ORCA’s entry and keeps every shortcut that was there, in order', async () => {
    const { dconf, keybinding, onChange } = installed();
    const result = await keybinding.install('<Super><Alt>o');
    expect(result).toMatchObject({ ok: true, status: { available: true, binding: '<Super><Alt>o' } });
    expect(dconf.list()).toEqual([mine(0), mine(1), ORCA_KEYBINDING_PATH]);
    expect([dconf.entry('name'), dconf.entry('command'), dconf.entry('binding')]).toEqual(['ORCA companion', '/opt/ORCA/orca --ozone-platform=x11 --toggle', '<Super><Alt>o']);
    // The entry is complete before GNOME sees it listed.
    expect(dconf.writes.map(([verb, schema, key]) => `${verb} ${schema === MEDIA_KEYS ? 'list' : 'entry'} ${key}`)).toEqual([
      'set entry name',
      'set entry command',
      'set entry binding',
      'set list custom-keybindings',
    ]);
    expect(keybinding.isSet()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('setting it up again changes the keys without listing ORCA twice', async () => {
    const { dconf, keybinding } = installed();
    await keybinding.install('<Super><Alt>o');
    await keybinding.install('<Control><Alt>k');
    expect(dconf.list()).toEqual([mine(0), mine(1), ORCA_KEYBINDING_PATH]);
    expect(dconf.entry('binding')).toBe('<Control><Alt>k');
    expect(dconf.writes.filter(([, schema]) => schema === MEDIA_KEYS)).toHaveLength(1);
  });

  it('removal drops only ORCA’s entry, clears it, and is idempotent', async () => {
    const { dconf, keybinding } = installed();
    await keybinding.install('<Super><Alt>o');
    const result = await keybinding.remove();
    expect(result).toMatchObject({ ok: true, status: { available: true, binding: null } });
    expect(dconf.list()).toEqual([mine(0), mine(1)]);
    expect([dconf.entry('name'), dconf.entry('command'), dconf.entry('binding')]).toEqual(['', '', '']);
    expect(keybinding.isSet()).toBe(false);
    const writes = dconf.writes.length;
    await keybinding.remove();
    expect(dconf.list()).toEqual([mine(0), mine(1)]);
    expect(dconf.writes.slice(writes).every(([verb]) => verb === 'reset')).toBe(true);
  });

  it('removal works the same when ORCA sits between other shortcuts', async () => {
    const dconf = fakeDconf([mine(0), ORCA_KEYBINDING_PATH, mine(1)]);
    const keybinding = createKeybinding({ gsettings: dconf.gsettings, execPath: '/opt/ORCA/orca', isPackaged: true });
    expect((await keybinding.status()).available).toBe(true);
    await keybinding.remove();
    expect(dconf.list()).toEqual([mine(0), mine(1)]);
  });

  it('never writes back a list it cannot read', async () => {
    const { dconf, keybinding } = installed();
    dconf.setRaw('custom-keybindings', "['/a/', oops]");
    expect(await keybinding.install('<Super><Alt>o')).toEqual({ ok: false, error: 'unreadable' });
    expect(await keybinding.remove()).toEqual({ ok: false, error: 'unreadable' });
    expect(dconf.writes).toEqual([]);
  });

  it('refuses keys that are not an accelerator, or would swallow typing, before writing anything', async () => {
    const { dconf, keybinding } = installed();
    for (const bad of ['o', '<Shift>a', '<Super>', "<Super>o'; rm -rf ~", '<Super>o --x', 42, null]) {
      expect(await keybinding.install(bad)).toEqual({ ok: false, error: 'bad-binding' });
    }
    expect(dconf.writes).toEqual([]);
  });

  it('a gsettings failure is reported, not thrown', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing: Gsettings = async ([verb]) => {
      if (verb === 'get') return '@as []';
      throw new Error('dconf is read-only');
    };
    const keybinding = createKeybinding({ gsettings: failing, execPath: '/opt/ORCA/orca', isPackaged: true });
    expect(await keybinding.install('<Super><Alt>o')).toEqual({ ok: false, error: 'failed' });
  });

  it('a source checkout reports it unavailable and never runs gsettings', async () => {
    const gsettings = vi.fn<Gsettings>();
    const keybinding = createKeybinding({ gsettings, execPath: '/repo/node_modules/electron/dist/electron', isPackaged: false });
    expect(await keybinding.status()).toEqual({ available: false, reason: expect.stringContaining('installed app') });
    expect(await keybinding.install('<Super><Alt>o')).toEqual({ ok: false, error: 'unavailable' });
    expect(await keybinding.remove()).toEqual({ ok: false, error: 'unavailable' });
    expect(gsettings).not.toHaveBeenCalled();
  });

  it('reports a change that landed as done, even when reading it back fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dconf = fakeDconf();
    let entryReadable = true;
    const gsettings: Gsettings = async (args) => {
      if (args[0] === 'get' && args[1] === ORCA_ENTRY && !entryReadable) throw new Error('dconf went away');
      return dconf.gsettings(args);
    };
    const keybinding = createKeybinding({ gsettings, execPath: '/opt/ORCA/orca', isPackaged: true });
    entryReadable = false;
    expect(await keybinding.install('<Super><Alt>o')).toMatchObject({ ok: true, status: { available: true, binding: '<Super><Alt>o' } });
    expect(dconf.list()).toEqual([mine(0), mine(1), ORCA_KEYBINDING_PATH]);
    expect(keybinding.isSet()).toBe(true);
    expect(await keybinding.remove()).toMatchObject({ ok: true, status: { available: true, binding: null } });
    expect(keybinding.isSet()).toBe(false);
  });

  it('status never rejects: a failing read of ORCA’s entry says unavailable', async () => {
    const dconf = fakeDconf([mine(0), ORCA_KEYBINDING_PATH]);
    const gsettings: Gsettings = async (args) => {
      if (args[1] === ORCA_ENTRY) throw new Error('No such schema');
      return dconf.gsettings(args);
    };
    const keybinding = createKeybinding({ gsettings, execPath: '/opt/ORCA/orca', isPackaged: true });
    await expect(keybinding.status()).resolves.toEqual({ available: false, reason: expect.stringContaining('needs GNOME') });
  });

  it('never writes back a list holding an escape it does not read', async () => {
    for (const odd of ["'/x\\n/'", "'/x\\t/'", "'/caf\\u00e9/'"]) {
      const { dconf, keybinding } = installed();
      dconf.setRaw('custom-keybindings', `['/a/', ${odd}]`);
      expect(await keybinding.install('<Super><Alt>o')).toEqual({ ok: false, error: 'unreadable' });
      expect(await keybinding.remove()).toEqual({ ok: false, error: 'unreadable' });
      expect(dconf.writes).toEqual([]);
    }
  });

  it('without GNOME’s schema it is unavailable', async () => {
    const keybinding = createKeybinding({ gsettings: async () => Promise.reject(new Error('No such schema')), execPath: '/opt/ORCA/orca', isPackaged: true });
    expect(await keybinding.status()).toEqual({ available: false, reason: expect.stringContaining('needs GNOME') });
  });
});

describe('text formats', () => {
  it('reads and writes GVariant string lists as gsettings prints them', () => {
    expect(parseStringList('@as []\n')).toEqual([]);
    expect(parseStringList("['/a/', '/b/']")).toEqual(['/a/', '/b/']);
    expect(parseStringList(`["it's", 'x\\'y']`)).toEqual(["it's", "x'y"]);
    // An escaped backslash before an n is a backslash and an n, and writes back the same.
    expect(parseStringList(`['/a\\\\n/']`)).toEqual(['/a\\n/']);
    expect(formatStringList(['/a\\n/'])).toBe(`['/a\\\\n/']`);
    expect(parseStringList(`['/a\\n/']`)).toBeNull();
    expect(parseGString(`'x\\ty'`)).toBeNull();
    expect(parseStringList("['/a/' '/b/']")).toBeNull();
    expect(parseStringList('nonsense')).toBeNull();
    expect(formatStringList([])).toBe('@as []');
    expect(parseStringList(formatStringList(['/a/', "it's"]))).toEqual(['/a/', "it's"]);
  });

  it('quotes the command the way GNOME splits it', () => {
    expect(toggleCommand('/opt/ORCA/orca')).toBe('/opt/ORCA/orca --ozone-platform=x11 --toggle');
    const odd = "/opt/Pat's ORCA/orca";
    // sh splits the same way as g_shell_parse_argv for these quotes.
    const argv = execFileSync('sh', ['-c', `printf '%s\\n' ${toggleCommand(odd)}`], { encoding: 'utf8' }).trim().split('\n');
    expect(argv).toEqual([odd, '--ozone-platform=x11', '--toggle']);
  });

  it('accepts accelerators with a real modifier', () => {
    expect(parseBinding(' <Super><Alt>o ')).toBe('<Super><Alt>o');
    expect(parseBinding('<Primary><Shift>F12')).toBe('<Primary><Shift>F12');
    expect(parseBinding('<shift><alt>space')).toBe('<shift><alt>space');
  });
});

/** The real gsettings binary, held to the memory backend so nothing reaches the user's dconf. */
const memoryGsettings = systemGsettings({ ...process.env, GSETTINGS_BACKEND: 'memory' });
const hasSchema = (() => {
  try {
    execFileSync('gsettings', ['list-keys', CUSTOM_KEYBINDING + ':' + ORCA_KEYBINDING_PATH], { env: { ...process.env, GSETTINGS_BACKEND: 'memory' }, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasSchema)('the real gsettings, memory backend only', () => {
  it('accepts every command install and remove send, with the real schema’s types', async () => {
    const keybinding = createKeybinding({ gsettings: memoryGsettings, execPath: "/opt/Pat's ORCA/orca", isPackaged: true });
    expect(await keybinding.status()).toMatchObject({ available: true, binding: null });
    expect(await keybinding.install('<Super><Alt>o')).toMatchObject({ ok: true });
    expect(await keybinding.remove()).toMatchObject({ ok: true });
  });

  it('rejects a malformed list, so the test above proves the values parse', async () => {
    await expect(memoryGsettings(['set', MEDIA_KEYS, 'custom-keybindings', "['/a/', "])).rejects.toThrow();
  });
});
