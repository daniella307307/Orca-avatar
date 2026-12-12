/** What a launch (first or second) asks for, parsed from its command line. */
export interface LaunchIntent {
  /** `--hidden`: start in the tray with no window (autostart uses this). */
  readonly hidden: boolean;
  /** `--toggle`: bring up the thing the global hotkey controls. */
  readonly toggle: boolean;
}

export type LaunchAction = 'none' | 'world' | 'toggle';

export function parseLaunchIntent(argv: readonly string[]): LaunchIntent {
  return { hidden: argv.includes('--hidden'), toggle: argv.includes('--toggle') };
}

/** `--hidden` always wins, so an autostart racing a manual launch never pops a window. */
export function launchAction(intent: LaunchIntent): LaunchAction {
  if (intent.hidden) return 'none';
  return intent.toggle ? 'toggle' : 'world';
}
