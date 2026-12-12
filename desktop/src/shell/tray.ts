import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import type { VoicePhase } from '../../../src/platform/contract';
import { voiceTrayItems, type VoiceTrayActions } from '../voice/trayItems';
import type { Autostart } from './autostart';

/** A checkbox the tray shows and flips. */
export interface Toggle {
  get(): boolean;
  set(on: boolean): void;
}

/** The opt-in GNOME shortcut for `orca --toggle`. Setting it up goes through a confirmation in the world window. */
export interface ShortcutItems {
  readonly available: boolean;
  isSet(): boolean;
  /** Opens the confirmation page; nothing is written from the tray. */
  setUp(): void;
  remove(): void;
}

export interface VoiceItems extends VoiceTrayActions {
  phase(): VoicePhase;
}

export interface TrayDeps {
  readonly iconPath: string;
  readonly openWorld: () => void;
  readonly quit: () => void;
  readonly autostart: Autostart;
  readonly companion: Toggle;
  readonly greetAtStartup: Toggle;
  readonly shortcut: ShortcutItems;
  readonly voice: VoiceItems;
}

export interface ShellTray {
  /** Redraws the menu from the current state, after something other than the tray changed it. */
  refresh(): void;
}

/** The tray menu holds only what works today. */
export function createTray({ iconPath, openWorld, quit, autostart, companion, greetAtStartup, shortcut, voice }: TrayDeps): ShellTray {
  const tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.setToolTip('ORCA');
  tray.on('click', openWorld);

  const checkbox = (label: string, toggle: Toggle): MenuItemConstructorOptions => ({
    label,
    type: 'checkbox',
    checked: toggle.get(),
    click: (item) => {
      toggle.set(item.checked);
      render();
    },
  });

  /** What the menu last drawn says, so a refresh that changes nothing leaves it (and its item ids) alone. */
  let drawn = '';
  /** A click rebuilds always, so the menu shows the real state when a change was refused. */
  const render = (always = true): void => {
    const availability = autostart.availability();
    const login: MenuItemConstructorOptions = {
      label: availability.available ? 'Start on login' : 'Start on login (installed app only)',
      type: 'checkbox',
      checked: autostart.isEnabled(),
      enabled: availability.available,
      click: (item) => {
        // A failed write (read-only or full disk) must not crash the main process. The rebuilt menu shows the file's real state.
        try {
          autostart.setEnabled(item.checked);
        } catch (error) {
          console.error('Start on login could not be changed:', error);
        }
        render();
      },
    };
    const template: MenuItemConstructorOptions[] = [
      { label: 'Open world', click: openWorld },
      checkbox('Show companion', companion),
      checkbox('Greet me at startup', greetAtStartup),
      ...voiceTrayItems(voice.phase(), voice),
      login,
      {
        label: shortcut.available ? 'Set up a keyboard shortcut…' : 'Set up a keyboard shortcut… (installed app only)',
        enabled: shortcut.available,
        click: shortcut.setUp,
      },
      ...(shortcut.isSet() ? [{ label: 'Remove keyboard shortcut', click: shortcut.remove }] : []),
      { type: 'separator' },
      { label: 'Quit', click: quit },
    ];
    const content = JSON.stringify(template, (_key, value: unknown) => (typeof value === 'function' ? undefined : value));
    if (!always && content === drawn) return;
    drawn = content;
    tray.setContextMenu(Menu.buildFromTemplate(template));
  };
  render();
  return { refresh: () => render(false) };
}
