// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUTOSTART_FILE, autostartEntry, autostartPath, configHome, createAutostart, quoteExecArg } from './autostart';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'orca-autostart-'));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

/** Reads an Exec value back the way a launcher does: undo string escapes, then split quoted arguments. */
function parseExec(value: string): string[] {
  const text = value.replace(/\\\\/g, '\\');
  const args: string[] = [];
  let cur = '';
  let inQuote = false;
  let has = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (inQuote) {
      if (c === '\\') cur += text[++i];
      else if (c === '"') inQuote = false;
      else cur += c;
    } else if (c === '"') {
      inQuote = true;
      has = true;
    } else if (c === ' ') {
      if (has || cur) args.push(cur);
      cur = '';
      has = false;
    } else {
      cur += c;
      has = true;
    }
  }
  if (has || cur) args.push(cur);
  return args.map((a) => a.replace(/%%/g, '%'));
}

const hasValidator = spawnSync('desktop-file-validate', ['--help']).error === undefined;
const deps = (isPackaged = true, execPath = '/opt/ORCA/orca') => ({ env: { XDG_CONFIG_HOME: tmp }, homedir: '/home/nobody', execPath, isPackaged });

describe('autostart paths', () => {
  it('uses XDG_CONFIG_HOME when absolute, otherwise ~/.config', () => {
    expect(configHome({ env: { XDG_CONFIG_HOME: '/x/cfg' }, homedir: '/home/u' })).toBe('/x/cfg');
    expect(configHome({ env: {}, homedir: '/home/u' })).toBe('/home/u/.config');
    expect(configHome({ env: { XDG_CONFIG_HOME: 'relative' }, homedir: '/home/u' })).toBe('/home/u/.config');
    expect(autostartPath({ env: {}, homedir: '/home/u' })).toBe(`/home/u/.config/autostart/${AUTOSTART_FILE}`);
    expect(AUTOSTART_FILE).toBe('com.orca.app.desktop');
  });
});

describe('autostart entry', () => {
  it('launches the installed binary on X11 with no window', () => {
    const entry = autostartEntry('/opt/ORCA/orca');
    expect(entry).toContain('Exec=/opt/ORCA/orca --ozone-platform=x11 --hidden\n');
    expect(entry).toContain('X-GNOME-Autostart-enabled=true');
  });

  it.each(['/opt/My ORCA/orca', '/opt/o"rca/orca', '/opt/$HOME/orca', '/opt/back\\slash/orca', '/opt/100%/orca', '/opt/`x`/orca'])(
    'round-trips the hard path %s',
    (exe) => {
      const exec = autostartEntry(exe).split('\n').find((l) => l.startsWith('Exec='))!.slice(5);
      expect(parseExec(exec)).toEqual([exe, '--ozone-platform=x11', '--hidden']);
    },
  );

  it('leaves plain arguments unquoted', () => {
    expect(quoteExecArg('/opt/ORCA/orca')).toBe('/opt/ORCA/orca');
    expect(quoteExecArg('a b')).toBe('"a b"');
  });

  it.skipIf(!hasValidator).each(['/opt/ORCA/orca', '/opt/My ORCA/orca', '/opt/o"rca/orca', '/opt/100%/orca'])(
    'passes desktop-file-validate for %s',
    (exe) => {
      const a = createAutostart(deps(true, exe));
      a.setEnabled(true);
      expect(() => execFileSync('desktop-file-validate', [autostartPath(deps())], { stdio: 'pipe' })).not.toThrow();
    },
  );
});

describe('createAutostart', () => {
  it('is off by default and writes nothing until enabled', () => {
    const a = createAutostart(deps());
    expect(a.isEnabled()).toBe(false);
    expect(existsSync(path.join(tmp, 'autostart'))).toBe(false);
  });

  it('writes the entry, and enabling twice leaves one identical file', () => {
    const a = createAutostart(deps());
    a.setEnabled(true);
    const first = readFileSync(autostartPath(deps()), 'utf8');
    a.setEnabled(true);
    expect(readFileSync(autostartPath(deps()), 'utf8')).toBe(first);
    expect(a.isEnabled()).toBe(true);
    expect(readdirSync(path.join(tmp, 'autostart'))).toEqual([AUTOSTART_FILE]);
  });

  it('removes the entry, and disabling twice is fine', () => {
    const a = createAutostart(deps());
    a.setEnabled(true);
    a.setEnabled(false);
    a.setEnabled(false);
    expect(a.isEnabled()).toBe(false);
    expect(existsSync(autostartPath(deps()))).toBe(false);
  });

  it('is unavailable from a source checkout, says why, and refuses to write', () => {
    const a = createAutostart(deps(false, '/repo/node_modules/electron/dist/electron'));
    const state = a.availability();
    expect(state.available).toBe(false);
    expect(state.available === false && state.reason).toMatch(/installed app/);
    expect(() => a.setEnabled(true)).toThrow(/installed app/);
    expect(existsSync(path.join(tmp, 'autostart'))).toBe(false);
  });

  it('still lets an unavailable build remove a stale entry', () => {
    createAutostart(deps(true)).setEnabled(true);
    const dev = createAutostart(deps(false));
    dev.setEnabled(false);
    expect(dev.isEnabled()).toBe(false);
  });
});
