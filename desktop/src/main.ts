import { app, protocol } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { APP_ID, createAutostart } from './shell/autostart';
import { APP_SCHEME, createAppHandler } from './shell/appProtocol';
import { registerIpc } from './shell/ipc';
import { launchAction, parseLaunchIntent, type LaunchIntent } from './shell/launch';
import { installSecurity } from './shell/security';
import { createTray } from './shell/tray';
import { createWorld } from './shell/world';

// All of this runs before `ready`. Do not `await` here: Electron defers `ready` until an ESM entry
// finishes evaluating, so a top-level `await app.whenReady()` deadlocks (ADR 0001).
app.setName('ORCA');
app.setDesktopName(`${APP_ID}.desktop`);

// Must be registered before `ready`. `standard` and `secure` give the page a real origin: localStorage, fetch and workers.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
installSecurity();

const resources = app.getAppPath(); // the repo in development, app.asar when packaged
const launch: LaunchIntent = parseLaunchIntent(process.argv);

if (!app.requestSingleInstanceLock()) {
  // The running instance gets our argv in `second-instance`. This process has nothing left to do.
  app.quit();
} else {
  // Closing the world window must not end the app: it lives in the tray.
  app.on('window-all-closed', () => undefined);

  void app.whenReady().then(() => {
    protocol.handle(APP_SCHEME, createAppHandler(path.join(resources, 'dist')));
    registerIpc();

    const world = createWorld({
      preloadPath: path.join(resources, 'desktop/out/preload.cjs'),
      iconPath: path.join(resources, 'desktop/assets/orca.png'),
      visible: process.env['ORCA_E2E_HIDE_WINDOWS'] !== '1',
    });
    const autostart = createAutostart({ env: process.env, homedir: os.homedir(), execPath: process.execPath, isPackaged: app.isPackaged });
    createTray({ iconPath: path.join(resources, 'desktop/assets/tray.png'), openWorld: world.show, quit: () => app.quit(), autostart });

    // Phase 4 retargets `--toggle` to the companion window by changing this one line.
    const toggleTarget = world.show;
    const handle = (intent: LaunchIntent): void => {
      const action = launchAction(intent);
      if (action === 'world') world.show();
      else if (action === 'toggle') toggleTarget();
    };

    app.on('second-instance', (_event, argv) => handle(parseLaunchIntent(argv)));
    handle(launch);
  });
}
