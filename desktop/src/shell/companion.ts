import { app, BrowserWindow, type WebContents } from 'electron';
import type { IpcEvents } from '../../../src/platform/contract';
import { APP_ORIGIN } from './appProtocol';
import { collapseTo, expandFrom, placeCompanion } from './placement';
import type { Rect, ShellSettings } from './settings';

/** Avatar plus a two-line bubble, and little else: every transparent pixel still blocks clicks on Linux. */
export const COMPANION_SIZE = { width: 220, height: 340 } as const;

/** Expanded into chat: room for a short conversation, the input and her portrait above it. */
export const CHAT_SIZE = { width: 380, height: 600 } as const;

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
  /** The displays' work areas now, for growing into chat and shrinking back. */
  readonly displays: () => { readonly workAreas: readonly Rect[]; readonly primary: Rect };
  /** Called after she is shown or hidden, so the tray can redraw its checkbox. */
  readonly onChange: () => void;
  /** Called when her page can no longer hold the microphone or play audio: it reloaded or navigated, its renderer died, the window was destroyed, or she was hidden. */
  readonly onAway: () => void;
}

export interface Companion {
  isShown(): boolean;
  /** Shows or hides her and remembers it. The window is built on first show and only hidden after that. */
  setShown(shown: boolean): void;
  toggle(): void;
  owns(contents: WebContents): boolean;
  /** Nothing happens while she has no window. */
  send<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void;
  /** Grows her window into chat, or back. Her remembered position stays the compact one. */
  setExpanded(expanded: boolean): void;
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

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
  /** While expanded: the compact window it grew from, and where the expanded one was put. */
  let expanded: { readonly from: Rect; readonly at: Rect } | null = null;

  /** The compact window this one stands for: the one it grew from, unless she was dragged since. */
  const compactRect = (bounds: Rect): Rect => {
    if (!expanded) return bounds;
    return sameRect(bounds, expanded.at) ? expanded.from : { ...COMPANION_SIZE, ...collapseTo(bounds, COMPANION_SIZE) };
  };

  const savePosition = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (win && !win.isDestroyed()) options.settings.setCompanionPosition(compactRect(win.getBounds()));
  };

  /** She cannot be resized by hand; main lets the window change size only for this. */
  const resize = (target: BrowserWindow, rect: Rect) => {
    target.setResizable(true);
    target.setBounds(rect);
    target.setResizable(false);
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
      if (win === created) {
        win = null;
        expanded = null;
      }
    });
    created.webContents.once('did-navigate', () => created.webContents.on('did-navigate', options.onAway));
    created.webContents.on('render-process-gone', options.onAway);
    created.webContents.on('destroyed', options.onAway);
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
      options.onAway();
    }
    options.onChange();
  }

  return {
    isShown: () => shown,
    setShown,
    toggle: () => setShown(!shown),
    owns: (contents) => win !== null && !win.isDestroyed() && win.webContents === contents,
    send(channel, payload) {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
    },
    setExpanded(next) {
      if (!win || win.isDestroyed() || next === (expanded !== null)) return;
      const bounds = win.getBounds();
      const { workAreas, primary } = options.displays();
      if (next) {
        const at = expandFrom(bounds, CHAT_SIZE, workAreas, primary);
        expanded = { from: bounds, at };
        resize(win, at);
        expanded = { from: bounds, at: win.getBounds() };
        // She was shown without focus; typing a message needs it. Clicking her already asked for it.
        if (options.visible) win.focus();
      } else {
        const back = placeCompanion(compactRect(bounds), COMPANION_SIZE, workAreas, primary);
        expanded = null;
        resize(win, back);
      }
    },
  };
}
