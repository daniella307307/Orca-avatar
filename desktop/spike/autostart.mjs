#!/usr/bin/env node
// Measure 9: XDG autostart entry. Electron's setLoginItemSettings does nothing on Linux, so the shell writes this file itself.
// Run directly to test against a TEMPORARY XDG_CONFIG_HOME (never the real one):  node desktop/spike/autostart.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Desktop Entry spec: quote any argument with spaces or reserved characters; escape \ " ` $ inside quotes. */
const quote = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `"${a.replace(/[\\"`$]/g, '\\$&')}"`);

export function autostartContent(execPath, args = ['--hidden']) {
  return [
    '[Desktop Entry]', 'Type=Application', 'Version=1.5', 'Name=ORCA', 'Comment=Your digital twin and desktop companion',
    `Exec=${[execPath, ...args].map(quote).join(' ').replace(/%/g, '%%')}`, 'Icon=orca', 'Terminal=false', 'StartupNotify=false',
    'X-GNOME-Autostart-enabled=true', 'X-GNOME-Autostart-Delay=5', '',
  ].join('\n');
}

const file = (configHome) => path.join(configHome, 'autostart', 'orca.desktop');
export function enableAutostart(configHome, execPath, args) {
  mkdirSync(path.dirname(file(configHome)), { recursive: true });
  writeFileSync(file(configHome), autostartContent(execPath, args));
}
export const disableAutostart = (configHome) => rmSync(file(configHome), { force: true }); // idempotent

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'orca-xdg-'));
  const real = path.join(os.homedir(), '.config/autostart/orca.desktop');
  enableAutostart(tmp, '/opt/ORCA/orca', ['--hidden']);
  enableAutostart(tmp, '/opt/ORCA/orca', ['--hidden']); // idempotent rewrite
  const p = file(tmp);
  console.log(readFileSync(p, 'utf8'));
  try { execFileSync('desktop-file-validate', [p], { stdio: 'pipe' }); console.log('desktop-file-validate: OK'); }
  catch (e) { console.log('desktop-file-validate FAILED:\n' + (e.stdout ?? '') + (e.stderr ?? '')); process.exitCode = 1; }
  // A path with a space must survive quoting too.
  console.log('quoted example:', autostartContent('/opt/My ORCA/orca', ['--hidden']).split('\n').find((l) => l.startsWith('Exec=')));
  disableAutostart(tmp); disableAutostart(tmp);
  console.log('removed (twice, idempotent):', !existsSync(p), '| real ~/.config/autostart/orca.desktop untouched:', !existsSync(real) ? 'absent' : 'PRESENT (not written by this script)');
  rmSync(tmp, { recursive: true });
}
