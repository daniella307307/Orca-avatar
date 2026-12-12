// Spike entry. `electron desktop/spike/main.mjs --task=<name> [--route=/muse] [--hold=ms]`.
// Use `npm run spike -- <task>` (desktop/spike/run.mjs) which adds the right Chromium flags.
import { app } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { registerAppScheme, handleAppScheme, report, sw } from './lib.mjs';

registerAppScheme();
// Proves the shell can choose XWayland itself (no launcher flag): `--self-x11` appends the switch before `ready`.
if (process.argv.includes('--self-x11')) app.commandLine.appendSwitch('ozone-platform', 'x11');
const task = sw('task', 'render');
// GNOME 50 portals identify the app by its installed .desktop file (see Electron's setDesktopName docs).
if (sw('desktop-name')) app.setDesktopName(sw('desktop-name'));

// Never touch the real ~/.config/orca profile or lock from a spike run.
const profile = path.join(os.tmpdir(), `orca-spike-${task}`);
app.setPath('userData', profile);
app.setPath('sessionData', profile);

app.on('window-all-closed', () => { /* tray-style: stay alive; tasks quit explicitly */ });

// Electron defers `ready` until an ESM entry finishes evaluating, so top-level `await app.whenReady()` deadlocks.
app.whenReady().then(async () => {
  handleAppScheme();
  report('env', {
    task, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
    argv: process.argv.slice(1).filter((a) => a.startsWith('--') && !a.startsWith('--task')),
    XDG_SESSION_TYPE: process.env.XDG_SESSION_TYPE, ozoneHint: app.commandLine.getSwitchValue('ozone-platform-hint'),
    ozone: app.commandLine.getSwitchValue('ozone-platform'),
  });

  const mod = await import(`./tasks/${task}.mjs`);
  try {
    await mod.run();
  } catch (e) {
    report('task-error', { task, error: String(e?.stack ?? e) });
  }
  if (!sw('keep')) app.quit();
});
