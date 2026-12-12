import { app, BrowserWindow, type WebContents } from 'electron';
import { APP_ORIGIN } from './appProtocol';
import type { Rect, ShellSettings } from './settings';

/** Avatar plus a two-line bubble, and little else: every transparent pixel still blocks clicks on Linux. */
export const COMPANION_SIZE = { width: 220, height: 340 } as const;

/** Saving on every `move` event during a drag would write dozens of times a second. */
const SAVE_POSITION_AFTER_MS = 400;

export interface CompanionOptions {
  readonly preloadPath: string;
  readonly iconPath: string;
  /** False in automated runs: the window is built and renders, but is never mapped on screen. */
  readonly visible: boolean;
  readonly settings: ShellSettings;
  /** Where to open, computed when the window is built so it uses the displays connected then. */
  readonly place: () => Rect;
  /** Called after she is shown or hidden, so the tray can redraw its checkbox. */
  readonly onChange: () => void;
}

export interface Companion {
  isShown(): boolean;
  /** Shows or hides her and remembers it. The window is built on first show and only hidden after that. */
  setShown(shown: boolean): void;
  toggle(): void;
  owns(contents: WebContents): boolean;
}

/**
 * The floating companion: frameless, transparent, above other windows, on every
 * workspace, out of the taskbar. Hiding keeps the window, so summoning her again
 * is instant; a hidden page stops its render loop (usePageVisible).
 */
export function createCompanion(options: CompanionOptions): Companion {
  let win: BrowserWindow | null = null;
  let shown = false;
  let quitting = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const savePosition = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (win && !win.isDestroyed()) options.settings.setCompanionPosition(win.getBounds());
  };

  app.on('before-quit', () => {
    quitting = true;
    if (saveTimer) savePosition();
  });

  const build = (): BrowserWindow => {
    const created = new BrowserWindow({
      ...options.place(),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // On XWayland, Electron 45's skipTaskbar never reaches _NET_WM_STATE (measured with xprop). Mutter keeps a
      // toolbar-type window out of the dock and Alt+Tab by itself: SKIP_TASKBAR and SKIP_PAGER appear at once.
      type: 'toolbar',
      alwaysOnTop: true,
      title: 'ORCA companion',
      icon: options.iconPath,
      webPreferences: {
        preload: options.preloadPath,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    // The level the spike measured as _NET_WM_STATE_ABOVE on XWayland (ADR 0001 section 2).
    created.setAlwaysOnTop(true, 'screen-saver');
    // Asked for before the window is mapped, this is lost (no _NET_WM_STATE_STICKY, measured), so ask once she is on screen.
    created.on('show', () => created.setVisibleOnAllWorkspaces(true));
    created.on('move', () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(savePosition, SAVE_POSITION_AFTER_MS);
    });
    // Alt+F4 on her hides her like the tray does; only quitting destroys the window.
    created.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      setShown(false);
    });
    created.on('closed', () => {
      if (win === created) win = null;
    });
    created.once('ready-to-show', () => {
      if (shown && options.visible) created.showInactive();
    });
    void created.loadURL(`${APP_ORIGIN}/companion.html?quality=low`);
    return created;
  };

  function setShown(next: boolean): void {
    shown = next;
    options.settings.setCompanionVisible(next);
    if (next) {
      if (win === null || win.isDestroyed()) win = build();
      // showInactive: summoning her never steals focus from what you are typing in.
      else if (options.visible) win.showInactive();
    } else {
      win?.hide();
    }
    options.onChange();
  }

  return {
    isShown: () => shown,
    setShown,
    toggle: () => setShown(!shown),
    owns: (contents) => win !== null && !win.isDestroyed() && win.webContents === contents,
  };
}
