import { BrowserWindow } from 'electron';
import { IPC, type WorldRoute } from '../../../src/platform/contract';
import { APP_ORIGIN } from './appProtocol';

export interface WorldOptions {
  readonly preloadPath: string;
  readonly iconPath: string;
  /** False in automated runs so a test never steals focus or covers the user's desktop. */
  readonly visible: boolean;
}

export interface World {
  /** Creates the window if needed, then shows and focuses it, on `route` when given. */
  show(route?: WorldRoute): void;
}

/**
 * The world window. Closing it destroys it (about 360 MiB freed, ADR 0001 section 8); the app and its
 * tray stay alive. The next `show()` builds a fresh one.
 */
export function createWorld(options: WorldOptions): World {
  let win: BrowserWindow | null = null;
  /** Whether the page listens for `orca:navigate`. It subscribes as its scripts run, so it does once it has loaded. */
  let loaded = false;
  /** The last page main asked for before then. A message sent earlier would reach no listener. */
  let waiting: WorldRoute | null = null;

  const build = (route: WorldRoute | '/'): BrowserWindow => {
    const created = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 360,
      minHeight: 520,
      show: false,
      title: 'ORCA',
      icon: options.iconPath,
      backgroundColor: '#e8defd',
      webPreferences: {
        preload: options.preloadPath,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    created.setMenuBarVisibility(false);
    created.once('ready-to-show', () => {
      if (options.visible) created.show();
    });
    created.on('closed', () => {
      if (win === created) win = null;
    });
    created.webContents.on('did-start-loading', () => {
      if (win === created) loaded = false;
    });
    created.webContents.on('did-finish-load', () => {
      if (win !== created) return;
      loaded = true;
      if (waiting) created.webContents.send(IPC.navigate, waiting);
      waiting = null;
    });
    void created.loadURL(`${APP_ORIGIN}${route}`);
    return created;
  };

  return {
    show(route) {
      if (win === null || win.isDestroyed()) {
        loaded = false;
        waiting = null;
        win = build(route ?? '/');
      } else {
        // An open world keeps its state and just changes page; one still loading changes page once it has loaded.
        if (route && loaded) win.webContents.send(IPC.navigate, route);
        else if (route) waiting = route;
        if (win.isMinimized()) win.restore();
        if (options.visible) win.show();
        win.focus();
      }
    },
  };
}
