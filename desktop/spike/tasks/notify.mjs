// Measure 5: Electron Notification reaches org.freedesktop.Notifications; click/action callbacks.
import { Notification } from 'electron';
import { spawn } from 'node:child_process';
import { report, sh, sleep, sw } from '../lib.mjs';

export async function run() {
  const monitor = spawn('stdbuf', ['-oL', 'dbus-monitor', '--session', "interface='org.freedesktop.Notifications'", "type='method_return'"]);
  let captured = '';
  monitor.stdout.on('data', (d) => (captured += d));
  await sleep(500);
  const events = [];
  const n = new Notification({ title: 'ORCA spike: test notification', body: 'Safe to ignore.', actions: [{ type: 'button', text: 'Open' }], silent: true });
  for (const ev of ['show', 'click', 'action', 'close', 'failed']) n.on(ev, (...a) => { events.push(ev); report('notification-event', { ev, args: a.slice(-1).map((x) => (typeof x === 'object' ? undefined : x)) }); });
  report('notification-supported', { value: Notification.isSupported() });
  n.show();
  await sleep(2000);
  const calls = captured.split('\n');
  const idx = calls.findIndex((l) => /member=Notify/.test(l));
  report('dbus-notify', { sawNotifyCall: idx >= 0, call: calls.slice(idx, idx + 16).map((l) => l.trim()).slice(0, 16) });
  // Notification id comes back in the method return after the call; use it to fake the server's ActionInvoked signal.
  // Replies carry no interface, so match the method_return to our Notify by destination + reply_serial. Only that one line is kept.
  const call = calls[idx] ?? '';
  const [, sender, serial] = call.match(/sender=(\S+) .* serial=(\d+)/) ?? [];
  const ret = calls.findIndex((l) => l.startsWith('method return') && l.includes(`destination=${sender}`) && l.includes(`reply_serial=${serial}`));
  const id = ret >= 0 ? calls[ret + 1]?.match(/uint32 (\d+)/)?.[1] : undefined;
  report('notification-id', { id: id ?? null });
  if (id) {
    report('synthetic-ActionInvoked-default', { gdbus: await sh('gdbus', ['emit', '--session', '--object-path', '/org/freedesktop/Notifications', '--signal', 'org.freedesktop.Notifications.ActionInvoked', `uint32 ${id}`, "'default'"]) });
    await sleep(800);
    report('synthetic-ActionInvoked-button', { gdbus: await sh('gdbus', ['emit', '--session', '--object-path', '/org/freedesktop/Notifications', '--signal', 'org.freedesktop.Notifications.ActionInvoked', `uint32 ${id}`, "'0'"]) });
    await sleep(800);
  }
  report('callbacks-seen', { events });
  const hold = Number(sw('hold', 0));
  if (hold) { report('holding', { ms: hold, hint: 'click the notification or its Open button' }); await sleep(hold); }
  monitor.kill();
}
