import { BrowserWindow } from 'electron';
import { APP_ORIGIN } from './appProtocol';

export interface WorldOptions {
  readonly preloadPath: string;
  readonly iconPath: string;
  /** False in automated runs so a test never steals focus or covers the user's desktop. */
  readonly visible: boolean;
}

export interface World {
  /** Creates the window if needed, then shows and focuses it. */
  show(): void;
}

/**
 * The world window. Closing it destroys it (about 360 MiB freed, ADR 0001 section 8); the app and its
 * tray stay alive. The next `show()` builds a fresh one.
 */
export function createWorld(options: WorldOptions): World {
  let win: BrowserWindow | null = null;

  const build = (): BrowserWindow => {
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
    void created.loadURL(`${APP_ORIGIN}/`);
    return created;
  };

  return {
    show() {
      if (win === null || win.isDestroyed()) win = build();
      else {
        if (win.isMinimized()) win.restore();
        if (options.visible) win.show();
        win.focus();
      }
    },
  };
}
