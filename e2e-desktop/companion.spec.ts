import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, worldCount, worldPage, type Launched, type Profile } from './launch';
import { clickTrayEntry, readTrayMenu } from './tray';

let shell: Launched | undefined;
let profile: Profile | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
});

const mainPid = (app: ElectronApplication): number => app.process().pid ?? Number.NaN;

/** Reads one value straight from the app's SQLite file, as a second reader would. */
function readKv(file: string, key: string): string | null {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return (db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  } finally {
    db.close();
  }
}
const storedState = (file: string, key: string) => JSON.parse(readKv(file, key) ?? 'null')?.state;

const avatarItems = (page: Page): Promise<string> => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? '');
const rendered = (page: Page) => expect.poll(() => avatarItems(page), { timeout: 60_000 }).not.toBe('');
const herState = (page: Page) => page.locator('main').getAttribute('data-state');
/** Her bubble saying `text`. Her window has a second live region, which waits for her focus line. */
const bubble = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

/** Watches her state every 50 ms (shorter than any performance) and returns every state seen. */
async function watchStates(page: Page, ms: number): Promise<string[]> {
  const seen = new Set<string>();
  const until = Date.now() + ms;
  while (Date.now() < until) {
    seen.add((await herState(page)) ?? '');
    await page.waitForTimeout(50);
  }
  return [...seen];
}

const runSecondInstance = (l: Launched, ...extra: string[]): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const { command, args, env } = l.secondInstance(...extra);
    const child = spawn(command, args, { env, stdio: 'ignore' });
    const timer = setTimeout(() => (child.kill('SIGTERM'), reject(new Error('second instance did not exit'))), 30_000);
    child.on('exit', (code) => (clearTimeout(timer), resolve(code)));
  });

async function trayEntry(app: ElectronApplication, label: string) {
  const pid = mainPid(app);
  await expect.poll(async () => (await readTrayMenu(pid))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  const menu = (await readTrayMenu(pid))!;
  return { bus: menu.bus, entry: menu.entries.find((e) => e.label === label)! };
}

const pieces = (page: Page) => page.getByRole('list', { name: 'Pieces', exact: true });
const piece = (page: Page, name: string) => pieces(page).getByRole('button', { name, exact: true });

test('an outfit worn in the world reaches the companion’s store and render, within a frame of the broadcast', async () => {
  shell = await launchShell();
  const world = await worldPage(shell.app);
  const companion = await companionPage(shell.app);
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  await rendered(world);
  await rendered(companion);
  expect(await avatarItems(companion)).not.toContain('builtin/mini-handbag');

  // Timestamps on one clock (epoch ms): main's send, the companion's store applied, and her rig re-rendered.
  await shell.app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')!.webContents;
    const send = wc.send.bind(wc);
    const g = globalThis as unknown as { __broadcasts: number[] };
    g.__broadcasts = [];
    wc.send = (channel: string, ...args: unknown[]) => {
      if (channel === 'orca:state-changed' && (args[0] as { key: string }).key === 'orca.closet.v1') g.__broadcasts.push(performance.timeOrigin + performance.now());
      send(channel, ...args);
    };
  });
  await companion.evaluate(() => {
    const w = window as unknown as { __applied: number[]; __rendered: number[]; orca: { storage: { onChange(l: (k: string) => void): void } } };
    w.__applied = [];
    w.__rendered = [];
    w.orca.storage.onChange((key) => key === 'orca.closet.v1' && w.__applied.push(performance.timeOrigin + performance.now()));
    new MutationObserver(() => w.__rendered.push(performance.timeOrigin + performance.now())).observe(document.documentElement, { attributeFilter: ['data-wardrobe-items'] });
  });

  const rounds = 12;
  for (let i = 0; i < rounds; i++) {
    const wearing = i % 2 === 0;
    await (wearing ? piece(world, 'Mini handbag') : world.getByRole('button', { name: 'Take off Mini handbag' })).click();
    await expect.poll(async () => (await avatarItems(companion)).includes('builtin/mini-handbag')).toBe(wearing);
    // The companion's own copy of the closet says the same.
    const closet = await companion.evaluate(() => JSON.parse((window as unknown as { orca: { storage: { getItem(k: string): string } } }).orca.storage.getItem('orca.closet.v1')).state.current);
    expect(JSON.stringify(closet).includes('builtin/mini-handbag')).toBe(wearing);
  }

  const broadcasts = await shell.app.evaluate(() => (globalThis as unknown as { __broadcasts: number[] }).__broadcasts);
  const { applied, render } = await companion.evaluate(() => {
    const w = window as unknown as { __applied: number[]; __rendered: number[] };
    return { applied: w.__applied, render: w.__rendered };
  });
  expect(broadcasts).toHaveLength(rounds);
  expect(applied).toHaveLength(rounds);
  const toApplied = applied.map((t, i) => t - broadcasts[i]!);
  // Each broadcast's first re-render after it.
  const toRendered = broadcasts.map((b) => (render.find((r) => r >= b) ?? Number.NaN) - b);
  const stats = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return { median: +s[Math.floor(s.length / 2)]!.toFixed(2), max: +s.at(-1)!.toFixed(2), min: +s[0]!.toFixed(2) };
  };
  console.log(`LATENCY ${JSON.stringify({ rounds, broadcastToAppliedMs: stats(toApplied), broadcastToRenderedMs: stats(toRendered) })}`);
  expect(stats(toApplied).max).toBeLessThan(1000 / 60);
});

test('edits from both windows to different stores all land in SQLite, and a restart shows them', async () => {
  profile = createProfile();
  shell = await launchShell({ profile });
  const world = await worldPage(shell.app);
  const companion = await companionPage(shell.app);
  await rendered(companion);

  // Interleaved: world, companion, world. The companion writes through its bridge, as its stores do.
  await world.goto('app://orca/dreams', { waitUntil: 'domcontentloaded' });
  await world.getByRole('button', { name: 'Make a wish' }).click();
  await world.getByLabel('What do you dream of?').fill('Swim with dolphins');
  await world.getByRole('button', { name: 'Add dream' }).click();
  await companion.evaluate(() => {
    const storage = (window as unknown as { orca: { storage: { getItem(k: string): string | null; setItem(k: string, v: string): void } } }).orca.storage;
    const me = JSON.parse(storage.getItem('orca.me.v1') ?? '{"state":{},"version":0}');
    storage.setItem('orca.me.v1', JSON.stringify({ ...me, state: { ...me.state, twinName: 'Luna' } }));
  });
  await world.goto('app://orca/diary', { waitUntil: 'domcontentloaded' });
  await world.getByLabel('Dear diary…').fill('Saw a heron today');
  await world.getByRole('button', { name: 'Save entry' }).click();

  // The world followed the companion's write without a reload.
  await expect(world.getByRole('link', { name: /Luna’s world/ })).toBeVisible();
  await expect.poll(() => storedState(profile!.database, 'orca.dreams.v1')?.dreams?.map((d: { text: string }) => d.text)).toEqual(['Swim with dolphins']);
  expect(storedState(profile.database, 'orca.diary.v1').entries.map((e: { text: string }) => e.text)).toEqual(['Saw a heron today']);
  expect(storedState(profile.database, 'orca.me.v1').twinName).toBe('Luna');

  await shell.close();
  shell = await launchShell({ profile });
  const again = await worldPage(shell.app);
  await again.goto('app://orca/dreams', { waitUntil: 'domcontentloaded' });
  await expect(again.getByText('Swim with dolphins')).toBeVisible();
  await expect(again.getByRole('link', { name: /Luna’s world/ })).toBeVisible();
  await again.goto('app://orca/diary', { waitUntil: 'domcontentloaded' });
  await expect(again.getByText('Saw a heron today')).toBeVisible();
});

test('a dream completed in the world makes the companion celebrate', async () => {
  shell = await launchShell();
  const world = await worldPage(shell.app);
  const companion = await companionPage(shell.app);
  await rendered(companion);
  await world.goto('app://orca/dreams', { waitUntil: 'domcontentloaded' });
  await world.getByRole('button', { name: 'Make a wish' }).click();
  await world.getByLabel('What do you dream of?').fill('Water the plants');
  await world.getByRole('button', { name: 'Add dream' }).click();
  await world.getByRole('checkbox').check();
  await expect.poll(() => herState(companion), { intervals: [50] }).toBe('celebrating');
  await expect(bubble(companion, 'Done! That’s one off the list ✦')).toBeVisible();
});

test('clicking her in the companion says hi, the world sees it, and only the handle drags the window', async () => {
  profile = createProfile();
  shell = await launchShell({ profile });
  const world = await worldPage(shell.app);
  // Her state shows on the world's stage; the corner Muse stays away while the companion is on the desktop.
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  const companion = await companionPage(shell.app);
  await rendered(companion);
  // The welcome and her startup greeting play first, and a one-shot of higher priority would swallow the click.
  await expect.poll(() => (storedState(profile!.database, 'orca.notifications.v1')?.items ?? []).length).toBe(1);
  await expect.poll(async () => (await watchStates(companion, 1500)).join(), { timeout: 30_000 }).toBe('idle');

  const handle = companion.getByTitle(/^Drag to move/);
  expect(await handle.evaluate((el) => getComputedStyle(el).getPropertyValue('app-region'))).toBe('drag');
  // Her middle is not under the handle, and nothing else in the page is a drag area.
  const target = { x: 110, y: 183 };
  const box = (await handle.boundingBox())!;
  expect(target.y < box.y || target.y > box.y + box.height).toBe(true);
  const dragAreas = await companion.evaluate(() => [...document.querySelectorAll('*')].filter((el) => getComputedStyle(el).getPropertyValue('app-region') === 'drag').length);
  expect(dragAreas).toBe(1);

  // Recording is opt-in; the history check below needs it on.
  await world.evaluate(() => window.orca!.context.set('recording', true));
  await companion.mouse.click(target.x, target.y);
  await expect.poll(() => herState(companion), { intervals: [50] }).toBe('interacting');
  // Relayed to the world's engine, and folded once into the shared history by main.
  await expect(world.getByRole('status').filter({ hasText: 'Playing' })).toBeVisible();
  await expect.poll(() => storedState(profile!.database, 'orca.activity.v1')?.interactions).toContain('avatar');
});

test('the first launch welcomes you once, however many windows start', async () => {
  profile = createProfile();
  shell = await launchShell({ profile });
  const world = await worldPage(shell.app);
  await companionPage(shell.app);
  const welcomes = () => (storedState(profile!.database, 'orca.notifications.v1')?.items ?? []).filter((n: { title: string }) => n.title.startsWith('Welcome to ORCA')).length;
  await expect.poll(welcomes).toBe(1);
  await world.reload();
  await world.waitForTimeout(1500);
  await shell.close();
  shell = await launchShell({ profile });
  await (await worldPage(shell.app)).waitForTimeout(2000);
  expect(welcomes()).toBe(1);
});

test('she greets you once at startup when the setting is on, and not when it is off', async () => {
  profile = createProfile();
  shell = await launchShell({ profile, args: ['--hidden'] });
  let companion = await companionPage(shell.app);
  await rendered(companion);
  await expect.poll(() => herState(companion), { intervals: [50] }).toBe('greeting');
  await expect(bubble(companion, 'Hey you ✦ good to see you.')).toBeVisible();
  // Once per app start: a reload of her page does not greet again.
  await companion.reload();
  await rendered(companion);
  expect(await watchStates(companion, 4000)).not.toContain('greeting');

  const { bus, entry } = await trayEntry(shell.app, 'Greet me at startup');
  expect(entry.checked).toBe(true);
  await clickTrayEntry(bus, entry.id);
  await expect.poll(() => readKv(profile!.database, 'shell.companion.greet')).toBe('false');

  await shell.close();
  shell = await launchShell({ profile, args: ['--hidden'] });
  companion = await companionPage(shell.app);
  await rendered(companion);
  expect(await watchStates(companion, 4000)).not.toContain('greeting');
  expect((await trayEntry(shell.app, 'Greet me at startup')).entry.checked).toBe(false);
});

test('--toggle and the tray show and hide her, a plain second launch still opens the world, and her visibility is kept', async () => {
  profile = createProfile();
  shell = await launchShell({ profile, args: ['--hidden'] });
  await companionPage(shell.app);
  const shown = async () => (await trayEntry(shell!.app, 'Show companion')).entry.checked;
  expect(await shown()).toBe(true);

  await runSecondInstance(shell, '--toggle');
  await expect.poll(shown).toBe(false);
  expect(readKv(profile.database, 'shell.companion.visible')).toBe('false');
  await runSecondInstance(shell, '--toggle');
  await expect.poll(shown).toBe(true);

  const { bus, entry } = await trayEntry(shell.app, 'Show companion');
  await clickTrayEntry(bus, entry.id);
  await expect.poll(shown).toBe(false);

  expect(await worldCount(shell.app)).toBe(0);
  await runSecondInstance(shell);
  await expect.poll(() => worldCount(shell!.app)).toBe(1);
  expect(await shown()).toBe(false);

  // The world never shows her twice: its corner Muse is there only while the companion is off the desktop.
  const world = await worldPage(shell.app);
  const corner = world.getByLabel('Muse, your digital twin');
  await expect(corner).toBeVisible();
  await runSecondInstance(shell, '--toggle');
  await expect.poll(shown).toBe(true);
  await expect(corner).toHaveCount(0);
  await world.reload();
  await expect(world.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(corner).toHaveCount(0);
  await runSecondInstance(shell, '--toggle');
  await expect.poll(shown).toBe(false);
  await expect(corner).toBeVisible();

  // Hidden when the app quit: the next start, autostart's --hidden included, does not even build her window.
  await shell.close();
  shell = await launchShell({ profile, args: ['--hidden'] });
  await (await trayEntry(shell.app, 'Show companion')).entry;
  expect(await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0);
  expect(await shown()).toBe(false);
});

const xprop = (id: number, prop: string) => execFileSync('xprop', ['-id', String(id), prop], { encoding: 'utf8' });
const xwininfo = (id: number) => execFileSync('xwininfo', ['-id', String(id)], { encoding: 'utf8' });
const companionWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'ORCA companion')!;
    return { xid: w.getNativeWindowHandle().readUInt32LE(0), visible: w.isVisible(), bounds: w.getBounds() };
  });

// The one test that maps a window on the real desktop, because xprop needs a real X window. It stays a few seconds.
test('on screen she is a 32-bit ARGB X window above others on every workspace, toggles for real, and reopens where you left her', async () => {
  test.skip(!process.env['DISPLAY'], 'needs an X display (XWayland)');
  profile = createProfile();
  shell = await launchShell({ profile, args: ['--hidden'], showWindows: true });
  await rendered(await companionPage(shell.app));
  await expect.poll(async () => (await companionWindow(shell!.app)).visible).toBe(true);
  const { xid } = await companionWindow(shell.app);
  const state = xprop(xid, '_NET_WM_STATE');
  console.log(`XPROP ${state.trim()}`);
  expect(state).toContain('_NET_WM_STATE_ABOVE');
  expect(state).toContain('_NET_WM_STATE_STICKY');
  expect(state).toContain('_NET_WM_STATE_SKIP_TASKBAR');
  const info = xwininfo(xid);
  console.log(`XWININFO ${info.split('\n').filter((l) => /Depth|Visual|Width|Height|Absolute/.test(l)).map((l) => l.trim()).join('; ')}`);
  expect(info).toMatch(/Depth: 32/);

  await runSecondInstance(shell, '--toggle');
  await expect.poll(async () => (await companionWindow(shell!.app)).visible).toBe(false);
  await runSecondInstance(shell, '--toggle');
  await expect.poll(async () => (await companionWindow(shell!.app)).visible).toBe(true);

  await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'ORCA companion')!.setPosition(300, 200));
  await expect.poll(() => readKv(profile!.database, 'shell.companion.position')).toBe('{"x":300,"y":200}');
  await shell.close();

  shell = await launchShell({ profile, args: ['--hidden'], showWindows: true });
  await companionPage(shell.app);
  await expect.poll(async () => (await companionWindow(shell!.app)).visible).toBe(true);
  const reopened = await companionWindow(shell.app);
  expect(reopened.bounds).toMatchObject({ x: 300, y: 200, width: 220, height: 340 });
  expect(xwininfo(reopened.xid)).toMatch(/Absolute upper-left X:\s+300\s[\s\S]*Absolute upper-left Y:\s+200\s/);
});
