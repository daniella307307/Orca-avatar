import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { MODE_LABELS, MODES, type Mode } from '../../../src/context/model';
import { FOCUS_CHOICES, focusChoiceLabel, focusLabel, type FocusState } from '../../../src/focus/model';
import type { VoiceStatus } from '../../../src/platform/contract';
import { trayTooltip } from '../../../src/voice/labels';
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
  status(): VoiceStatus;
}

export interface ModeItems {
  get(): Mode | null;
  set(mode: Mode | null): void;
}

export interface FocusItems {
  state(): FocusState;
  start(minutes: number | null): void;
  end(): void;
  openSettings(): void;
}

export interface PauseItem {
  readonly label: string;
  resume(): void;
}

export interface PrivacyItems {
  modesOn(): boolean;
  pauses(): readonly PauseItem[];
  openPanel(): void;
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
  readonly mode: ModeItems;
  readonly privacy: PrivacyItems;
  readonly focus: FocusItems;
}

export interface ShellTray {
  /** Redraws the menu from the current state, after something other than the tray changed it. */
  refresh(): void;
}

/** The tray menu holds only what works today. */
export function createTray({ iconPath, openWorld, quit, autostart, companion, greetAtStartup, shortcut, voice, mode, privacy, focus }: TrayDeps): ShellTray {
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
    const current = mode.get();
    const choice = (label: string, value: Mode | null): MenuItemConstructorOptions => ({
      label,
      type: 'radio',
      checked: current === value,
      click: () => {
        mode.set(value);
        render();
      },
    });
    const session = focus.state();
    const focusMenu: MenuItemConstructorOptions = {
      label: 'Focus',
      submenu: [
        ...(session.state === 'on'
          ? [
              { label: `Focus: ${focusLabel(session, Date.now())}`, enabled: false },
              {
                label: 'End focus',
                click: () => {
                  focus.end();
                  render();
                },
              },
              { type: 'separator' as const },
            ]
          : []),
        ...FOCUS_CHOICES.map((minutes): MenuItemConstructorOptions => ({
          label: focusChoiceLabel(minutes),
          click: () => {
            focus.start(minutes);
            render();
          },
        })),
        { type: 'separator' },
        { label: 'Check-in settings…', click: focus.openSettings },
      ],
    };
    const template: MenuItemConstructorOptions[] = [
      { label: 'Open world', click: openWorld },
      checkbox('Show companion', companion),
      checkbox('Greet me at startup', greetAtStartup),
      ...(privacy.modesOn() ? [{ label: 'Mode', submenu: [choice('None', null), ...MODES.map((m) => choice(MODE_LABELS[m], m))] }] : []),
      ...privacy.pauses().flatMap((pause): MenuItemConstructorOptions[] => [
        { label: pause.label, enabled: false },
        {
          label: `Resume ${pause.label.split(' paused')[0]!.toLowerCase()}`,
          click: () => {
            pause.resume();
            render();
          },
        },
      ]),
      focusMenu,
      { label: 'Privacy and memory…', click: privacy.openPanel },
      ...voiceTrayItems(voice.status(), voice).map(({ label, click, enabled }): MenuItemConstructorOptions => ({ label, click, ...(enabled === false ? { enabled } : {}) })),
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
    tray.setToolTip(trayTooltip(voice.status()));
    if (!always && content === drawn) return;
    drawn = content;
    tray.setContextMenu(Menu.buildFromTemplate(template));
  };
  render();
  return { refresh: () => render(false) };
}
