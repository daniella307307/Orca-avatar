import path from 'node:path';
import { APP_ID } from './autostart';

/** What a launch (first or second) asks for, parsed from its command line. */
export interface LaunchIntent {
  /** `--hidden`: start with no world window (autostart uses this). The companion still follows her saved visibility. */
  readonly hidden: boolean;
  /** `--toggle`: show or hide the companion (what the global hotkey runs). */
  readonly toggle: boolean;
}

export type LaunchAction = 'none' | 'world' | 'toggle';

export function parseLaunchIntent(argv: readonly string[]): LaunchIntent {
  return { hidden: argv.includes('--hidden'), toggle: argv.includes('--toggle') };
}

/** `--hidden` always wins, so an autostart racing a manual launch never pops the world or flips the companion. */
export function launchAction(intent: LaunchIntent): LaunchAction {
  if (intent.hidden) return 'none';
  return intent.toggle ? 'toggle' : 'world';
}

/**
 * Electron's profile folder, which also holds the single-instance lock. Left alone, Electron names it after
 * package.json's `name` in a source checkout (`~/.config/orca`) and after the product name when installed
 * (`~/.config/ORCA`): two locks over one database, so both could run at once. Both use this folder instead,
 * unless the command line gave `--user-data-dir` (tests do), in which case Electron keeps that one: null.
 */
export const profileDir = (appData: string, userDataDirGiven: boolean): string | null => (userDataDirGiven ? null : path.join(appData, APP_ID));
