import { _electron as electron, type ElectronApplication } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const repoRoot = path.resolve(import.meta.dirname, '..');
/** Set to test a packaged build (for example desktop/release/linux-unpacked/orca) instead of the checkout. */
export const packagedExecutable = process.env['ORCA_E2E_APP'];

export interface Launched {
  readonly app: ElectronApplication;
  /** XDG_CONFIG_HOME for this run. Never the real one. */
  readonly configHome: string;
  readonly userDataDir: string;
  /** Command line for a second `orca` process that shares this run's profile and lock. */
  readonly secondInstance: (...extra: string[]) => { command: string; args: string[]; env: Record<string, string> };
  readonly close: () => Promise<void>;
}

const definedEnv = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));

const baseArgs = (userDataDir: string): string[] => ['--no-sandbox', '--ozone-platform=x11', `--user-data-dir=${userDataDir}`];

/** Starts the shell with a throwaway profile and config home, with its windows kept hidden. */
export async function launchShell(extraArgs: string[] = []): Promise<Launched> {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-'));
  const configHome = path.join(temp, 'config');
  const userDataDir = path.join(temp, 'userdata');
  const env = { ...definedEnv(), XDG_CONFIG_HOME: configHome, ORCA_E2E_HIDE_WINDOWS: '1' };
  const appArgs = [...(packagedExecutable ? [] : [repoRoot]), ...baseArgs(userDataDir)];
  const app = await electron.launch({ executablePath: packagedExecutable, args: [...appArgs, ...extraArgs], env, cwd: repoRoot });
  return {
    app,
    configHome,
    userDataDir,
    secondInstance: (...extra) => ({
      command: packagedExecutable ?? path.join(repoRoot, 'node_modules/electron/dist/electron'),
      args: [...appArgs, ...extra],
      env,
    }),
    close: async () => {
      await app.close().catch(() => undefined);
      rmSync(temp, { recursive: true, force: true });
    },
  };
}
