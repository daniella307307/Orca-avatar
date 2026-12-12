// Measure 3: globalShortcut under X11/XWayland and via the GlobalShortcuts portal (Wayland, `--portal`).
// Whether it fires while another app is focused cannot be seen from here: run `npm run spike:manual`.
import { globalShortcut } from 'electron';
import { spawn } from 'node:child_process';
import { report, sleep, sw } from '../lib.mjs';

const ACCEL = 'Control+Alt+Shift+O';

export async function run() {
  const monitor = spawn('stdbuf', ['-oL', 'dbus-monitor', '--session', "interface='org.freedesktop.portal.GlobalShortcuts'", "interface='org.freedesktop.portal.Request'", "type='method_call',interface='org.freedesktop.host.portal.Registry'"]);
  let captured = '';
  monitor.stdout.on('data', (d) => (captured += d));
  await sleep(500);

  const t0 = Date.now();
  const ok = globalShortcut.register(ACCEL, () => report('shortcut-fired', { accel: ACCEL, at: new Date().toISOString() }));
  report('register', { accel: ACCEL, returned: ok, isRegistered: globalShortcut.isRegistered(ACCEL), tookMs: Date.now() - t0 });
  await sleep(4000);
  report('portal-dbus-traffic', { lines: captured.split('\n').filter((l) => /member=(Register|CreateSession|BindShortcuts|ListShortcuts|Response|Activated)|string "|uint32|boolean/.test(l) && !/NameAcquired|NameLost/.test(l)).map((l) => l.trim().slice(0, 160)).slice(0, 60) });
  monitor.kill();

  const hold = Number(sw('hold', 0));
  if (hold) {
    report('holding', { ms: hold, hint: `press ${ACCEL} while another app is focused` });
    await sleep(hold);
  }
  globalShortcut.unregisterAll();
}
