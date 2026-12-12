import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ORCA_BRIDGE_KEYS } from '../src/platform/contract';
import { launchShell, packagedExecutable, type Launched } from './launch';
import { clickTrayEntry, readTrayMenu } from './tray';

let shell: Launched | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
});

const windowCount = (app: ElectronApplication): Promise<number> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const mainPid = (app: ElectronApplication): number => {
  const pid = app.process().pid;
  if (pid === undefined) throw new Error('no pid');
  return pid;
};

/** Runs a second `orca` process and waits for it to exit (a second instance quits at once). */
const runSecondInstance = (l: Launched, ...extra: string[]): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const { command, args, env } = l.secondInstance(...extra);
    const child = spawn(command, args, { env, stdio: 'ignore' });
    const timer = setTimeout(() => (child.kill('SIGTERM'), reject(new Error('second instance did not exit'))), 30_000);
    child.on('exit', (code) => (clearTimeout(timer), resolve(code)));
  });

interface PageWatch {
  readonly errors: string[];
  readonly csp: () => Promise<string[]>;
}

/** Loads a route fresh with listeners attached from the first byte, so nothing is missed. */
async function openRoute(page: Page, route: string): Promise<PageWatch> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = seen;
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} blocked ${e.blockedURI}`));
  });
  // 'load' would also wait on the Google Fonts stylesheet, which is network-bound and not what these tests judge.
  await page.goto(`app://orca${route}`, { waitUntil: 'domcontentloaded' });
  return { errors, csp: () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp) };
}

const avatarItems = (page: Page): Promise<string> => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? '');

test('the world renders the avatar with no errors and no CSP violations', async () => {
  shell = await launchShell();
  const page = await shell.app.firstWindow();
  const watch = await openRoute(page, '/muse');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(() => avatarItems(page), { timeout: 60_000 }).not.toBe('');
  // Let a few seconds of frames and late asset loads pass before judging.
  await page.waitForTimeout(4000);
  expect(await watch.csp()).toEqual([]);
  expect(watch.errors).toEqual([]);
  expect(page.url()).toBe('app://orca/muse');
});

test('every route renders under the CSP without violations', async () => {
  shell = await launchShell();
  const page = await shell.app.firstWindow();
  for (const route of ['/', '/dreams', '/diary', '/inbox']) {
    const watch = await openRoute(page, route);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await page.waitForTimeout(1500);
    expect({ route, csp: await watch.csp(), errors: watch.errors }).toEqual({ route, csp: [], errors: [] });
  }
});

test('the renderer sees only the typed bridge, never node', async () => {
  shell = await launchShell();
  const page = await shell.app.firstWindow();
  await openRoute(page, '/');
  expect(await page.evaluate(() => Object.keys((window as unknown as { orca: object }).orca).sort())).toEqual([...ORCA_BRIDGE_KEYS].sort());
  expect(await page.evaluate(() => [typeof require, typeof process, typeof module, typeof Buffer])).toEqual(['undefined', 'undefined', 'undefined', 'undefined']);
  const info = await page.evaluate(() => (window as unknown as { orca: { appInfo(): Promise<unknown> } }).orca.appInfo());
  expect(info).toMatchObject({ name: 'ORCA', packaged: packagedExecutable !== undefined });
});

test('permissions are denied and the page cannot leave app://orca', async () => {
  shell = await launchShell();
  const page = await shell.app.firstWindow();
  await openRoute(page, '/');
  const perms = await page.evaluate(async () => {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'granted', (e: Error) => e.name);
    const notif = await Notification.requestPermission();
    return { mic, notif };
  });
  expect(perms.mic).toBe('NotAllowedError');
  expect(perms.notif).not.toBe('granted');

  expect(await page.evaluate(() => window.open('https://example.com/') === null)).toBe(true);
  await page.evaluate(() => void (location.href = 'https://example.com/'));
  await page.waitForTimeout(1500);
  expect(page.url()).toMatch(/^app:\/\/orca\//);
  expect(await windowCount(shell.app)).toBe(1);
});

test('closing the world window keeps the app alive, and a second launch or --toggle brings it back', async () => {
  shell = await launchShell();
  const page = await shell.app.firstWindow();
  await openRoute(page, '/');

  await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()));
  await expect.poll(() => windowCount(shell!.app)).toBe(0);
  // The main process still answers, and the tray is still registered.
  expect(await shell.app.evaluate(({ app }) => app.getName())).toBe('ORCA');
  expect(await readTrayMenu(mainPid(shell.app))).not.toBeNull();

  expect(await runSecondInstance(shell)).toBe(0);
  await expect.poll(() => windowCount(shell!.app)).toBe(1);

  await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close()));
  await expect.poll(() => windowCount(shell!.app)).toBe(0);
  await runSecondInstance(shell, '--toggle');
  await expect.poll(() => windowCount(shell!.app)).toBe(1);

  // An autostart racing a manual launch must not pop another window.
  await runSecondInstance(shell, '--hidden');
  expect(await windowCount(shell.app)).toBe(1);
});

test('--hidden starts in the tray with no window', async () => {
  shell = await launchShell(['--hidden']);
  await expect.poll(async () => (await readTrayMenu(mainPid(shell!.app)))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(await windowCount(shell.app)).toBe(0);
});

test('the tray holds only working items, and Start on login writes and removes the XDG entry', async () => {
  shell = await launchShell(['--hidden']);
  const pid = mainPid(shell.app);
  await expect.poll(async () => (await readTrayMenu(pid))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  const menu = (await readTrayMenu(pid))!;
  const labels = menu.entries.filter((e) => e.type !== 'separator').map((e) => e.label);
  expect(labels).toEqual(['Open world', expect.stringMatching(/^Start on login/), 'Quit']);

  const entry = path.join(shell.configHome, 'autostart', 'com.orca.app.desktop');
  const login = menu.entries.find((e) => e.label.startsWith('Start on login'))!;
  expect(login.type).toBe('checkmark');
  expect(login.checked).toBe(false);
  expect(existsSync(entry)).toBe(false);

  if (packagedExecutable === undefined) {
    // A source checkout runs the bare electron binary, so the item is disabled and says why.
    expect(login.enabled).toBe(false);
    expect(login.label).toContain('installed app only');
    return;
  }
  expect(login.enabled).toBe(true);
  await clickTrayEntry(menu.bus, login.id);
  await expect.poll(() => existsSync(entry)).toBe(true);
  expect(readFileSync(entry, 'utf8')).toContain(`Exec=${packagedExecutable} --ozone-platform=x11 --hidden`);
  expect(() => execFileSync('desktop-file-validate', [entry])).not.toThrow();
  // The tray rebuilds its menu after a click, so find the item again by label.
  const loginNow = async () => (await readTrayMenu(pid))!.entries.find((e) => e.label.startsWith('Start on login'))!;
  await expect.poll(async () => (await loginNow()).checked).toBe(true);

  await clickTrayEntry(menu.bus, (await loginNow()).id);
  await expect.poll(() => existsSync(entry)).toBe(false);
  await expect.poll(async () => (await loginNow()).checked).toBe(false);
});

test('Open world from the tray opens the window', async () => {
  shell = await launchShell(['--hidden']);
  const pid = mainPid(shell.app);
  await expect.poll(async () => (await readTrayMenu(pid))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  const menu = (await readTrayMenu(pid))!;
  await clickTrayEntry(menu.bus, menu.entries.find((e) => e.label === 'Open world')!.id);
  await expect.poll(() => windowCount(shell!.app)).toBe(1);
});

test('the CSP is really enforced on app:// pages', async () => {
  shell = await launchShell();
  const page = await shell.app.firstWindow();
  const watch = await openRoute(page, '/');
  const outcome = await page.evaluate(async () => {
    const fetched = await fetch('https://example.com/').then(() => 'allowed', () => 'blocked');
    // `page.evaluate` itself bypasses the CSP, so test with a script element, which the page's policy governs.
    const script = document.createElement('script');
    script.textContent = 'window.__inlineRan = true';
    document.head.append(script);
    await new Promise((r) => setTimeout(r, 200));
    const evaled = (window as unknown as { __inlineRan?: boolean }).__inlineRan ? 'allowed' : 'blocked';
    return { fetched, evaled };
  });
  expect(outcome).toEqual({ fetched: 'blocked', evaled: 'blocked' });
  expect((await watch.csp()).join('\n')).toMatch(/connect-src.*example\.com/);
  expect((await watch.csp()).join('\n')).toMatch(/script-src/);
});
