import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import type { Autostart } from './autostart';

export interface TrayDeps {
  readonly iconPath: string;
  readonly openWorld: () => void;
  readonly quit: () => void;
  readonly autostart: Autostart;
}

/** The tray menu holds only what works today: open the world, start on login, quit. */
export function createTray({ iconPath, openWorld, quit, autostart }: TrayDeps): Tray {
  const tray = new Tray(nativeImage.createFromPath(iconPath));
  tray.setToolTip('ORCA');
  tray.on('click', openWorld);

  const render = (): void => {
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
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open world', click: openWorld }, login, { type: 'separator' }, { label: 'Quit', click: quit }]));
  };
  render();
  return tray;
}
