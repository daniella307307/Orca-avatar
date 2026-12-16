import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const repoRoot = path.resolve(import.meta.dirname, '..');
/** Set to test a packaged build (for example desktop/release/linux-unpacked/orca) instead of the checkout. */
export const packagedExecutable = process.env['ORCA_E2E_APP'];

/** A throwaway home for one or more runs: profile, XDG config (autostart) and XDG data (orca.db). Never the real ones. */
export interface Profile {
  readonly root: string;
  readonly configHome: string;
  readonly dataHome: string;
  readonly userDataDir: string;
  readonly database: string;
  readonly remove: () => void;
}

export function createProfile(): Profile {
  const root = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-'));
  const dataHome = path.join(root, 'data');
  return {
    root,
    configHome: path.join(root, 'config'),
    dataHome,
    userDataDir: path.join(root, 'userdata'),
    database: path.join(dataHome, 'orca', 'orca.db'),
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}

export interface Launched {
  readonly app: ElectronApplication;
  readonly profile: Profile;
  /** Command line for a second `orca` process that shares this run's profile and lock. */
  readonly secondInstance: (...extra: string[]) => { command: string; args: string[]; env: Record<string, string> };
  /** Quits the app. The profile is removed too, unless the test passed its own to `launchShell`. */
  readonly close: () => Promise<void>;
}

export interface LaunchOptions {
  readonly args?: readonly string[];
  /** Reuse a profile across launches (a restart). The caller removes it. */
  readonly profile?: Profile;
  /** Map windows on screen. Only for checks that need a real X window; keep those short. */
  readonly showWindows?: boolean;
  /** Extra environment for the app, on top of the throwaway homes. */
  readonly env?: Readonly<Record<string, string>>;
}

/** Test switches a run sets only on purpose, through `env`. */
const OPT_IN = new Set(['ORCA_E2E_ASSISTANT', 'ORCA_E2E_KEYRING', 'ORCA_E2E_OPENROUTER_URL']);

/** This shell's environment, minus anything that could reach Anthropic or OpenRouter: no test ever sends a message to either. */
const definedEnv = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !e[0].startsWith('ANTHROPIC_') && !e[0].startsWith('OPENROUTER_') && !OPT_IN.has(e[0])));

/** Starts the shell with a throwaway profile, config home and data home, with its windows kept hidden. */
export async function launchShell({ args = [], profile: given, showWindows = false, env: extra = {} }: LaunchOptions = {}): Promise<Launched> {
  const profile = given ?? createProfile();
  // GSETTINGS_BACKEND=memory: nothing the app or a test runs can change the user's real GNOME settings.
  const env: Record<string, string> = { ...definedEnv(), ...extra, XDG_CONFIG_HOME: profile.configHome, XDG_DATA_HOME: profile.dataHome, GSETTINGS_BACKEND: 'memory' };
  if (showWindows) delete env['ORCA_E2E_HIDE_WINDOWS'];
  else env['ORCA_E2E_HIDE_WINDOWS'] = '1';
  // --password-store=basic: the app never opens the person's real keyring (and so refuses to store a key).
  const appArgs = [...(packagedExecutable ? [] : [repoRoot]), '--no-sandbox', '--ozone-platform=x11', '--password-store=basic', `--user-data-dir=${profile.userDataDir}`];
  const app = await electron.launch({ executablePath: packagedExecutable, args: [...appArgs, ...args], env, cwd: repoRoot });
  return {
    app,
    profile,
    secondInstance: (...extra) => ({
      command: packagedExecutable ?? path.join(repoRoot, 'node_modules/electron/dist/electron'),
      args: [...appArgs, ...extra],
      env,
    }),
    close: async () => {
      await app.close().catch(() => undefined);
      if (!given) profile.remove();
    },
  };
}

export const runSecondInstance = (l: Launched, ...extra: string[]): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const { command, args, env } = l.secondInstance(...extra);
    const child = spawn(command, args, { env, stdio: 'ignore' });
    const timer = setTimeout(() => (child.kill('SIGTERM'), reject(new Error('second instance did not exit'))), 30_000);
    child.on('exit', (code) => (clearTimeout(timer), resolve(code)));
  });

const isCompanion = (page: Page) => page.url().startsWith('app://orca/companion.html');
const isWorld = (page: Page) => page.url().startsWith('app://orca/') && !isCompanion(page);

async function findPage(app: ElectronApplication, match: (page: Page) => boolean, what: string): Promise<Page> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const found = app.windows().find(match);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no ${what} window appeared`);
}

/** The companion's page, once its window exists and has started loading. */
export const companionPage = (app: ElectronApplication): Promise<Page> => findPage(app, isCompanion, 'companion');

/** The world's page. */
export const worldPage = (app: ElectronApplication): Promise<Page> => findPage(app, isWorld, 'world');

/** How many world windows exist. The companion is never counted. */
export const worldCount = (app: ElectronApplication): Promise<number> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.getTitle() !== 'ORCA companion').length);
