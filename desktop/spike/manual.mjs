#!/usr/bin/env node
// Guided manual checks for ADR 0001: the things only a human at the desktop can see.
//   npm run spike:manual            (about 10 minutes; Ctrl+C at any time cleans up)
// Each step opens a spike window/tray/notification, tells you what to look at, and records y/n answers.
// It writes nothing to your config. Step 6 (portal) asks first before adding one temporary launcher file.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const results = {};
let child;
let tempDesktop;

const cleanup = () => {
  try { child?.kill('SIGTERM'); } catch { /* gone */ }
  if (tempDesktop) rmSync(tempDesktop, { force: true });
};
process.on('SIGINT', () => { cleanup(); console.log('\nStopped.'); process.exit(130); });
process.on('exit', cleanup);

const ask = async (q) => (await rl.question(`  ? ${q} `)).trim();
const yn = async (q) => /^y/i.test(await ask(`${q} [y/n]`));

/** Start a spike task, stream the lines that matter, return a stop() that resolves with everything it printed. */
function start(task, flags, extra = [], watch = /menu-click|notification-event|moved-event|shortcut-fired|"register"|tray-click|position-after-hold/) {
  const lines = [];
  child = spawn(process.execPath, [path.join(here, 'run.mjs'), task, ...flags, '--hold=900000', ...extra], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  const onData = (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      lines.push(line);
      if (watch.test(line)) console.log('    ' + line.replace('SPIKE_RESULT ', '').slice(0, 160));
    }
  };
  child.stdout.on('data', onData); child.stderr.on('data', onData);
  return async () => {
    const c = child;
    c.kill('SIGTERM');
    await new Promise((r) => { c.once('exit', r); setTimeout(() => { c.kill('SIGKILL'); r(); }, 4000); });
    return lines;
  };
}
const count = (lines, re) => lines.filter((l) => re.test(l)).length;
const wait = async (msg) => { await ask(msg + ' (press Enter when done)'); };

console.log(`
ORCA desktop spike: manual checks
=================================
Each step opens something on your desktop for a moment. Answer y/n and press Enter.
No settings are changed. Close nothing yourself: the script closes what it opens.
`);

// 1. Tray
console.log('\n[1/6] Tray icon and menu');
let stop = start('tray', ['--x11']);
await new Promise((r) => setTimeout(r, 4000));
console.log('  Look at the top bar (right side) for a small dark-purple icon with a lilac arc. Click it.');
console.log('  Expected menu: Show companion, Open world, Start listening, Pause awareness, Quit. Click "Open world" once.');
results.trayIconVisible = await yn('Did you see the tray icon?');
results.trayMenuOpens = await yn('Did the menu open with those entries?');
let out = await stop();
results.trayClicksReceived = count(out, /"key":"menu-click"/);

// 2. Notification
console.log('\n[2/6] Notification');
stop = start('notify', ['--x11']);
await new Promise((r) => setTimeout(r, 3000));
console.log('  A notification titled "ORCA spike: test notification" should appear. Click its body (not the Open button) if you can.');
results.notificationVisible = await yn('Did you see the notification?');
results.notificationHasOpenButton = await yn('Did it show an "Open" button?');
out = await stop();
results.notificationClickCallbacks = count(out, /"ev":"(click|action)"/);

// 3 and 4. Always-on-top and drag, XWayland then native Wayland
for (const [n, label, flag] of [[3, 'B: XWayland (--ozone-platform=x11)', '--x11'], [4, 'A: native Wayland (--ozone-platform=wayland)', '--wayland']]) {
  console.log(`\n[${n}/6] Floating window, option ${label}`);
  stop = start('window', [flag]);
  await new Promise((r) => setTimeout(r, 4500));
  console.log('  A small pink/purple window appears. Try, in this order:');
  console.log('   a) Open another app (terminal, browser, files). Click it and drag it so it overlaps the pink window.');
  console.log('   b) Drag the pink window by its PURPLE bar and let go.');
  const key = flag === '--x11' ? 'x11' : 'wayland';
  results[`${key}AlwaysOnTop`] = await yn('Did the pink window stay ABOVE the other app\'s window?');
  results[`${key}DragMoves`] = await yn('Did dragging the purple bar move the window?');
  results[`${key}Notes`] = await ask('Anything odd (window placed somewhere unexpected, flicker, blurry)? Enter to skip:');
  out = await stop();
  results[`${key}MovedEvents`] = count(out, /moved-event/);
}

// 5. Global shortcut on XWayland
console.log('\n[5/6] Global shortcut via Electron globalShortcut (XWayland / X11 grab)');
stop = start('shortcut', ['--x11']);
await new Promise((r) => setTimeout(r, 3000));
console.log('  Click on ANOTHER app (e.g. this terminal or a browser), then press Ctrl+Alt+Shift+O twice.');
await wait('Pressed it twice?');
out = await stop();
results.x11ShortcutFiredWhileOtherAppFocused = count(out, /shortcut-fired/);
console.log(`  The spike counted ${results.x11ShortcutFiredWhileOtherAppFocused} firing(s).`);

// 6. Portal on native Wayland
console.log('\n[6/6] Global shortcut through the GlobalShortcuts portal (native Wayland)');
console.log('  GNOME 50 only accepts portal shortcuts from apps that have an installed .desktop file.');
console.log('  I can add ONE temporary launcher: ~/.local/share/applications/com.orca.spike.desktop (removed at the end).');
if (await yn('Add it for this test?')) {
  const dir = path.join(os.homedir(), '.local/share/applications');
  mkdirSync(dir, { recursive: true });
  tempDesktop = path.join(dir, 'com.orca.spike.desktop');
  if (existsSync(tempDesktop)) { console.log('  File already exists; skipping step 6 to avoid touching it.'); tempDesktop = undefined; }
  else {
    writeFileSync(tempDesktop, `[Desktop Entry]\nType=Application\nName=ORCA spike\nExec=${path.join(root, 'node_modules/electron/dist/electron')} --no-sandbox ${path.join(here, 'main.mjs')}\nNoDisplay=true\n`);
    await new Promise((r) => setTimeout(r, 1500));
    stop = start('shortcut', ['--wayland'], ['--desktop-name=com.orca.spike']);
    await new Promise((r) => setTimeout(r, 4000));
    console.log('  GNOME may now show a dialog asking to approve a shortcut. DO NOT assume anything: read it.');
    results.portalDialogAppeared = await yn('Did an approval dialog appear?');
    if (results.portalDialogAppeared) results.portalDialogText = await ask('What did it say (one line)?');
    results.portalApproved = results.portalDialogAppeared ? await yn('Did you approve it?') : null;
    console.log('  Now click another app and press Ctrl+Alt+Shift+O twice (or whatever the dialog assigned).');
    await wait('Done?');
    out = await stop();
    results.portalShortcutFired = count(out, /shortcut-fired/);
    rmSync(tempDesktop, { force: true });
    console.log('  Temporary launcher removed.' + (results.portalApproved ? ' (GNOME may keep the approval in its own shortcut settings; remove it in Settings > Apps if you like.)' : ''));
    tempDesktop = undefined;
  }
} else {
  results.portalSkipped = true;
}

console.log('\n=============== Copy everything below this line back to the assistant ===============');
console.log('MANUAL_RESULTS ' + JSON.stringify(results, null, 2));
rl.close();
