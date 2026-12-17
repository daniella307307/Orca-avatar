import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ORCA_BRIDGE_KEYS } from '../src/platform/contract';
import { companionPage, launchShell, packagedExecutable, worldCount, worldPage, type Launched } from './launch';
import { clickTrayEntry, readTrayMenu } from './tray';

let shell: Launched | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
});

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
  const page = await worldPage(shell.app);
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
  const page = await worldPage(shell.app);
  for (const route of ['/', '/dreams', '/diary', '/inbox']) {
    const watch = await openRoute(page, route);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await page.waitForTimeout(1500);
    expect({ route, csp: await watch.csp(), errors: watch.errors }).toEqual({ route, csp: [], errors: [] });
  }
});

test('the sidebar reaches the desktop pages, so voice can be turned on without the tray', async () => {
  shell = await launchShell();
  const page = await worldPage(shell.app);
  await openRoute(page, '/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const [name, heading] of [['Focus', /Focus/], ['Memory', /remembers/], ['Privacy', /Privacy/], ['Voice', /Talk to her/]] as const) {
    await nav.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
  }
  await expect(page.getByRole('switch', { name: /^Voice is/ })).toBeVisible();
});

test('the bottom bar stays readable down to the narrowest world window, every link reachable by name', async () => {
  shell = await launchShell();
  const page = await worldPage(shell.app);
  await openRoute(page, '/diary');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const names = ['Me', 'Diary', 'Dreams', /^Inbox/, 'Voice', 'Focus', 'Memory', 'Privacy', /^Muse/];
  for (const width of [360, 480, 800]) {
    await shell.app.evaluate(({ BrowserWindow }, w) => {
      const world = BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes('companion'));
      world?.setContentSize(w, 720);
    }, width);
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    // What each link shows fits inside it, so no two labels run into each other.
    const spill = await nav.getByRole('link').evaluateAll((links) => links.filter((a) => a.scrollWidth > a.clientWidth + 1).map((a) => a.textContent));
    expect([width, spill]).toEqual([width, []]);
    for (const name of names) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await nav.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Privacy/);
});

/** Both windows must hold to the same isolation rules. Each test runs on a fresh launch. */
const pages = [
  { name: 'world', route: '/', open: worldPage },
  { name: 'companion', route: '/companion.html?quality=low', open: companionPage },
] as const;

for (const { name, route, open } of pages) {
  test(`${name}: the renderer sees only the typed bridge, never node`, async () => {
    shell = await launchShell();
    const page = await open(shell.app);
    await openRoute(page, route);
    expect(await page.evaluate(() => Object.keys((window as unknown as { orca: object }).orca).sort())).toEqual([...ORCA_BRIDGE_KEYS].sort());
    expect(await page.evaluate(() => [typeof require, typeof process, typeof module, typeof Buffer])).toEqual(['undefined', 'undefined', 'undefined', 'undefined']);
    const info = await page.evaluate(() => (window as unknown as { orca: { appInfo(): Promise<unknown> } }).orca.appInfo());
    expect(info).toMatchObject({ name: 'ORCA', packaged: packagedExecutable !== undefined });
  });

  test(`${name}: permissions are denied and the page cannot leave app://orca`, async () => {
    shell = await launchShell();
    const page = await open(shell.app);
    await openRoute(page, route);
    const perms = await page.evaluate(async () => {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'granted', (e: Error) => e.name);
      const notif = await Notification.requestPermission();
      return { mic, notif };
    });
    expect(perms.mic).toBe('NotAllowedError');
    expect(perms.notif).not.toBe('granted');

    // Links leave through the system browser. Record them instead of opening one on the desktop.
    await shell.app.evaluate(({ shell: os }) => {
      const opened: string[] = [];
      (globalThis as unknown as { __opened: string[] }).__opened = opened;
      os.openExternal = async (url: string) => void opened.push(url);
    });
    const windowsBefore = await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    expect(await page.evaluate(() => window.open('https://example.com/a') === null)).toBe(true);
    await page.evaluate(() => void (location.href = 'https://example.com/b'));
    await page.waitForTimeout(1500);
    expect(page.url()).toMatch(/^app:\/\/orca\//);
    expect(await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(windowsBefore);
    expect(await shell.app.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)).toEqual(['https://example.com/a', 'https://example.com/b']);
  });

  test(`${name}: the CSP is really enforced`, async () => {
    shell = await launchShell();
    const page = await open(shell.app);
    const watch = await openRoute(page, route);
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
}

test('the companion renders her with no errors and no CSP violations', async () => {
  shell = await launchShell();
  const page = await companionPage(shell.app);
  const watch = await openRoute(page, '/companion.html?quality=low');
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(() => avatarItems(page), { timeout: 60_000 }).not.toBe('');
  await page.waitForTimeout(4000);
  expect(await watch.csp()).toEqual([]);
  expect(watch.errors).toEqual([]);
  // The lean page: no router, no navigation, no modules.
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('closing the world window keeps the app alive, and a second launch brings it back', async () => {
  shell = await launchShell();
  const page = await worldPage(shell.app);
  await openRoute(page, '/');
  const closeWorld = () =>
    shell!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.getTitle() !== 'ORCA companion').forEach((w) => w.close()));

  await closeWorld();
  await expect.poll(() => worldCount(shell!.app)).toBe(0);
  // The main process still answers, and the tray is still registered.
  expect(await shell.app.evaluate(({ app }) => app.getName())).toBe('ORCA');
  expect(await readTrayMenu(mainPid(shell.app))).not.toBeNull();

  expect(await runSecondInstance(shell)).toBe(0);
  await expect.poll(() => worldCount(shell!.app)).toBe(1);

  // An autostart racing a manual launch must not pop another window.
  await runSecondInstance(shell, '--hidden');
  expect(await worldCount(shell.app)).toBe(1);
});

test('--hidden starts with no world window', async () => {
  shell = await launchShell({ args: ['--hidden'] });
  await expect.poll(async () => (await readTrayMenu(mainPid(shell!.app)))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(await worldCount(shell.app)).toBe(0);
});

test('the tray holds only working items, and Start on login writes and removes the XDG entry', async () => {
  shell = await launchShell({ args: ['--hidden'] });
  const pid = mainPid(shell.app);
  await expect.poll(async () => (await readTrayMenu(pid))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  const menu = (await readTrayMenu(pid))!;
  const labels = menu.entries.filter((e) => e.type !== 'separator').map((e) => e.label);
  expect(labels).toEqual(['Open world', 'Show companion', 'Greet me at startup', 'Mode', 'None', 'Coding', 'Studying', 'Working', 'Relaxing', 'Focus', '25 minutes', '50 minutes', '90 minutes', 'Until I stop', 'Check-in settings…', 'Privacy and memory…', 'Voice…', expect.stringMatching(/^Start on login/), expect.stringMatching(/^Set up a keyboard shortcut…/), 'Quit']);

  const entry = path.join(shell.profile.configHome, 'autostart', 'com.orca.app.desktop');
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
  shell = await launchShell({ args: ['--hidden'] });
  const pid = mainPid(shell.app);
  await expect.poll(async () => (await readTrayMenu(pid))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  const menu = (await readTrayMenu(pid))!;
  await clickTrayEntry(menu.bus, menu.entries.find((e) => e.label === 'Open world')!.id);
  await expect.poll(() => worldCount(shell!.app)).toBe(1);
});
