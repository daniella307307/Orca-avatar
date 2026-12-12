import { mkdirSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/** Reverse-DNS id shared by the .desktop file, `desktopName` and the autostart entry. */
export const APP_ID = 'com.orca.app';
export const AUTOSTART_FILE = `${APP_ID}.desktop`;

/** Electron's `setLoginItemSettings` does nothing on Linux, so we write the XDG autostart entry ourselves. */
export type Availability = { readonly available: true } | { readonly available: false; readonly reason: string };

export interface AutostartDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homedir: string;
  readonly execPath: string;
  readonly isPackaged: boolean;
}

/** `$XDG_CONFIG_HOME` when it is an absolute path (the spec says to ignore relative ones), else `~/.config`. */
export function configHome({ env, homedir }: Pick<AutostartDeps, 'env' | 'homedir'>): string {
  const xdg = env['XDG_CONFIG_HOME'];
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(homedir, '.config');
}

export const autostartPath = (deps: Pick<AutostartDeps, 'env' | 'homedir'>): string =>
  path.join(configHome(deps), 'autostart', AUTOSTART_FILE);

/**
 * Desktop Entry spec: an Exec argument with reserved characters is double-quoted, and inside the quotes
 * `"`, `` ` ``, `$` and `\` take a backslash. The whole value is then a "string" type, where each
 * backslash is escaped again. `%` is a field code, so a literal one is written `%%`.
 */
export function quoteExecArg(arg: string): string {
  const quoted = /^[\w@%+=:,./-]+$/.test(arg) ? arg : `"${arg.replace(/[\\"`$]/g, '\\$&')}"`;
  return quoted.replace(/\\/g, '\\\\').replace(/%/g, '%%');
}

/** Flags every autostart launch needs: the X11 backend (ADR 0001) and no window. */
export const AUTOSTART_ARGS = ['--ozone-platform=x11', '--hidden'] as const;

export function autostartEntry(execPath: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.5',
    'Name=ORCA',
    'Comment=Your digital twin and desktop companion',
    `Exec=${[execPath, ...AUTOSTART_ARGS].map(quoteExecArg).join(' ')}`,
    'Icon=orca',
    'Terminal=false',
    'StartupNotify=false',
    'X-GNOME-Autostart-enabled=true',
    'X-GNOME-Autostart-Delay=5',
    '',
  ].join('\n');
}

export interface Autostart {
  availability(): Availability;
  isEnabled(): boolean;
  /** Idempotent: enabling twice rewrites the same file, disabling twice is a no-op. */
  setEnabled(enabled: boolean): void;
}

export function createAutostart(deps: AutostartDeps): Autostart {
  const file = autostartPath(deps);
  const availability = (): Availability =>
    deps.isPackaged
      ? { available: true }
      : { available: false, reason: 'Start on login needs the installed app. A source checkout runs the bare Electron binary.' };
  return {
    availability,
    isEnabled: () => existsSync(file),
    setEnabled(enabled) {
      if (!enabled) {
        rmSync(file, { force: true });
        return;
      }
      const state = availability();
      if (!state.available) throw new Error(state.reason);
      mkdirSync(path.dirname(file), { recursive: true });
      const staging = `${file}.${process.pid}.tmp`;
      writeFileSync(staging, autostartEntry(deps.execPath));
      renameSync(staging, file);
    },
  };
}
