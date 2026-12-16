import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, worldPage, type Launched, type Profile } from './launch';
import { captureNotices, notices, pressNotice } from './notifications';
import { clickTrayEntry, readTrayMenu } from './tray';

/**
 * A minute lasts 200 ms in main's focus and check-in timing, so 25 minutes is 5 seconds, 60 minutes 12 and 90 minutes
 * 18. Nothing else changes under it: the chip and the page still count real minutes, and quiet hours the real clock.
 */
const env = { ORCA_E2E_ASSISTANT: 'scripted', ORCA_E2E_FOCUS_MINUTE_MS: '200' };
const HOUR_MS = 12_000;
const realMinutes = { ORCA_E2E_ASSISTANT: 'scripted' };
const oneSecondMinutes = { ...env, ORCA_E2E_FOCUS_MINUTE_MS: '1000' };

let shell: Launched | undefined;
let profile: Profile | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
});

function query<T>(file: string, sql: string): T[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(sql).all() as T[];
  } finally {
    db.close();
  }
}
const readKv = (file: string, key: string) => query<{ value: string }>(file, `SELECT value FROM kv WHERE key = '${key}'`)[0]?.value ?? null;
const notes = (file: string) => query<{ content: string }>(file, "SELECT content FROM messages WHERE role = 'system' ORDER BY id").map((m) => String(JSON.parse(m.content)));
const log = (file: string) => JSON.parse(readKv(file, 'orca.context-log') ?? '[]') as { kind: string; value: string; source: string }[];
const focusLog = (file: string) => log(file).filter((e) => e.kind === 'focus').map((e) => `${e.value} from ${e.source}`);
const runtime = (file: string) => JSON.parse(readKv(file, 'shell.focus.runtime') ?? '{"count":0}') as { count: number; session: number | null; endAnnounced: boolean; lastSpokeAt: number | null };
const focusState = (file: string) => JSON.parse(readKv(file, 'orca.focus') ?? '{"state":"off"}') as { state: string; startedAt?: number; endsAt?: number | null };
const snoozedUntil = (file: string) => (JSON.parse(readKv(file, 'orca.check-ins') ?? '{}') as { snoozedUntil?: number | null }).snoozedUntil ?? null;
const timeline = (file: string) => (JSON.parse(readKv(file, 'orca.activity.v1') ?? '{"state":{"entries":[]}}') as { state: { entries: { label: string }[] } }).state.entries.map((e) => e.label);

const conversation = (page: Page) => page.getByRole('list', { name: 'Conversation' });
const focusButton = (page: Page) => page.getByTestId('focus-chip').getByRole('button', { name: 'Focus…' });
const chipTime = (page: Page) => page.getByTestId('focus-chip').getByText(/^Focus: /);
const input = (page: Page) => page.getByLabel('Message Muse');
const onScreen = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? ''), { timeout: 60_000 }).not.toBe('');
const pid = (app: ElectronApplication) => app.process().pid!;

async function expand(app: ElectronApplication): Promise<Page> {
  const page = await companionPage(app);
  await page.getByRole('button', { name: 'Chat with Muse' }).click();
  await expect(conversation(page)).toBeVisible();
  await onScreen(page);
  return page;
}

async function say(page: Page, text: string, reply: string) {
  await expect(page.locator('main')).not.toHaveAttribute('data-state', /^(greeting|exploring|interacting|notification|celebrating)$/, { timeout: 30_000 });
  const said = conversation(page).getByText(reply, { exact: true });
  const before = await said.count();
  await input(page).fill(text);
  await input(page).press('Enter');
  await expect.poll(() => said.count()).toBeGreaterThan(before);
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
}

const trayEntries = async (app: ElectronApplication) => {
  await expect.poll(async () => (await readTrayMenu(pid(app)))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  return (await readTrayMenu(pid(app)))!;
};
const trayLabels = async (app: ElectronApplication) => (await trayEntries(app)).entries.map((e) => e.label);
async function clickTray(app: ElectronApplication, label: string | RegExp) {
  const menu = await trayEntries(app);
  const entry = menu.entries.find((e) => (typeof label === 'string' ? e.label === label : label.test(e.label)));
  if (!entry) throw new Error(`no tray item ${String(label)}`);
  await clickTrayEntry(menu.bus, entry.id);
}

async function worldAt(app: ElectronApplication, route: string): Promise<Page> {
  const world = await worldPage(app);
  await world.goto(`app://orca${route}`, { waitUntil: 'domcontentloaded' });
  return world;
}

const worldChat = async (app: ElectronApplication) => {
  const world = await worldAt(app, '/muse');
  await world.getByRole('tab', { name: 'Chat' }).click();
  return world;
};

/** Quiet hours around the local time now, or none at all. The selects hold minutes after midnight. */
async function setQuietHours(page: Page, quiet: 'none' | 'now') {
  const d = new Date();
  const slot = Math.floor((d.getHours() * 60 + d.getMinutes()) / 30) * 30;
  const [from, to] = quiet === 'none' ? [0, 0] : [(slot - 30 + 1440) % 1440, (slot + 60) % 1440];
  await page.getByRole('combobox', { name: 'Quiet hours from' }).selectOption(String(from));
  await page.getByRole('combobox', { name: 'to', exact: true }).selectOption(String(to));
}

const shots = () => {
  const dir = process.env['ORCA_E2E_SHOTS'] ?? path.join(process.env['TMPDIR'] ?? '/tmp', 'orca-focus-shots');
  mkdirSync(dir, { recursive: true });
  return (name: string) => path.join(dir, name);
};

test('a session from the tray shows in both chips, her line comes at the planned end, and Take a break ends it everywhere', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: oneSecondMinutes });
  const her = await expand(shell.app);
  const panel = await worldAt(shell.app, '/privacy');
  await panel.getByRole('switch', { name: 'Recording is off' }).click();
  await expect(panel.getByRole('switch', { name: 'Recording is on' })).toBeChecked();
  const world = await worldChat(shell.app);
  await expect.poll(() => timeline(profile!.database).length).toBeGreaterThan(0);
  await expect(focusButton(world)).toBeVisible();

  await clickTray(shell.app, '25 minutes');
  await expect(chipTime(her)).toHaveText(/^Focus: \d+ min left$/);
  await expect(chipTime(world)).toHaveText(/^Focus: \d+ min left$/);
  await expect.poll(async () => (await trayLabels(shell!.app)).some((l) => /^Focus: \d+ min left$/.test(l))).toBe(true);
  expect(await trayLabels(shell.app)).toContain('End focus');
  await her.screenshot({ path: shots()('chip-running.png') });

  // Her line, with both buttons, in the companion and in the world.
  for (const page of [her, world]) {
    const line = page.getByTestId('focus-line');
    await expect(line).toContainText('Your time is up', { timeout: 60_000 });
    await expect(line.getByRole('button')).toHaveText(['Keep going', 'Take a break']);
  }
  await world.getByTestId('focus-line').getByRole('button', { name: 'Take a break' }).click();
  await expect(her.getByTestId('focus-line')).toHaveCount(0);
  await expect(world.getByTestId('focus-line')).toHaveCount(0);
  await expect(focusButton(her)).toBeVisible();
  await expect(focusButton(world)).toBeVisible();
  await expect.poll(async () => (await trayLabels(shell!.app)).includes('End focus')).toBe(false);
  expect(focusState(profile.database).state).toBe('off');
  expect(focusLog(profile.database)).toEqual(['start from tray', 'end from world']);
  expect(timeline(profile.database).length).toBeGreaterThan(0);
  expect(readKv(profile.database, 'orca.activity.v1')).not.toMatch(/focus/i);
});

test('her tool starts a session and the next turn’s note carries its line; she ends it the same way', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: realMinutes });
  const her = await expand(shell.app);

  await say(her, 'Please start a 25 minute focus', 'Focus started.');
  await expect(conversation(her).getByText('Focus: 25 minutes')).toBeVisible();
  await expect(chipTime(her)).toContainText('Focus:');
  await say(her, 'Hello there', 'You said: Hello there');
  expect(notes(profile.database).at(-1)).toMatch(/^Focus session: started \d\d:\d\d, 25 minutes, \d+ left\.$/m);
  expect(focusLog(profile.database)).toEqual(['start from tool']);

  await say(her, 'end focus', 'Focus ended.');
  await expect(focusButton(her)).toBeVisible();
  await say(her, 'end focus', 'No focus session was running.');
  expect(focusLog(profile.database)).toEqual(['start from tool', 'end from tool']);
  await say(her, 'Hello again', 'You said: Hello again');
  expect(notes(profile.database).at(-1)).not.toContain('Focus session');
});

test('the chip starts a session from the keyboard, and the arrow keys start nothing', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: realMinutes });
  const her = await expand(shell.app);
  const choices = her.getByRole('group', { name: 'Start focus' });
  await focusButton(her).focus();
  await her.keyboard.press('ArrowDown');
  await her.keyboard.press('ArrowUp');
  await her.keyboard.press('Enter');
  await expect(choices).toBeVisible();
  await her.keyboard.press('Tab');
  await expect(choices.getByRole('button', { name: '25 minutes' })).toBeFocused();
  await her.keyboard.press('ArrowDown');
  await her.keyboard.press('Escape');
  await expect(choices).toHaveCount(0);
  await expect(focusButton(her)).toBeFocused();
  expect(focusState(profile.database).state).toBe('off');
  expect(focusLog(profile.database)).toEqual([]);

  await her.keyboard.press('Enter');
  await her.keyboard.press('Tab');
  await her.keyboard.press('Enter');
  await expect(her.getByTestId('focus-chip').getByRole('button', { name: 'End focus' })).toBeFocused();
  expect(focusState(profile.database)).toMatchObject({ state: 'on', endsAt: expect.any(Number) });
  expect(focusLog(profile.database)).toEqual(['start from companion']);
  await her.keyboard.press('Enter');
  await expect(focusButton(her)).toBeFocused();
  expect(focusState(profile.database).state).toBe('off');
});

test('in the compact companion her line sits low, inside the window and clear of her face', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env });
  const her = await companionPage(shell.app);
  await onScreen(her);
  const page = await worldAt(shell.app, '/focus');
  await setQuietHours(page, 'none');
  await page.getByRole('button', { name: 'Start until i stop' }).click();

  const tallestLine = her.getByTestId('focus-line');
  await expect(tallestLine.getByRole('button')).toHaveText(['Take a break', 'Keep going', 'No more today'], { timeout: 60_000 });
  const box = (await tallestLine.boundingBox())!;
  const view = await her.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const bottomOfHerFace = view.height / 3;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(box.y).toBeGreaterThan(bottomOfHerFace);
  await her.screenshot({ path: shots()('line-compact.png') });
});

test('keep going, then running long, brings one check-in with its three buttons, and No more today holds the next until tomorrow morning', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env });
  const her = await expand(shell.app);
  const page = await worldAt(shell.app, '/focus');
  await setQuietHours(page, 'none');
  await page.getByRole('combobox', { name: /At most/ }).selectOption('3');

  await clickTray(shell.app, '25 minutes');
  const line = her.getByTestId('focus-line');
  await expect(line.getByRole('button')).toHaveText(['Keep going', 'Take a break']);
  await line.getByRole('button', { name: 'Keep going' }).click();
  await expect(line).toHaveCount(0);
  await expect(chipTime(her)).toContainText('Focus:');
  expect(focusState(profile.database).state).toBe('on');

  // Sixty minutes later, once.
  await expect(line.getByRole('button')).toHaveText(['Take a break', 'Keep going', 'No more today'], { timeout: HOUR_MS + 15_000 });
  expect(runtime(profile.database).count).toBe(1);
  const pressedAt = Date.now();
  await line.getByRole('button', { name: 'No more today' }).click();
  await expect(line).toHaveCount(0);
  const tomorrowMorning = (t: number) => new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + 1, 8).getTime();
  await expect.poll(() => snoozedUntil(profile!.database)).not.toBeNull();
  expect([tomorrowMorning(pressedAt), tomorrowMorning(Date.now())]).toContain(snoozedUntil(profile.database));
  await expect(page.getByRole('group', { name: 'Snooze check-ins' }).getByRole('status')).toContainText('Snoozed until');
  await page.screenshot({ path: shots()('focus-page.png'), fullPage: true });

  await page.waitForTimeout(HOUR_MS + 6_000);
  await expect(line).toHaveCount(0);
  expect(runtime(profile.database).count).toBe(1);
  // Resuming lets the one that waited come, once.
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(line.getByRole('button')).toHaveText(['Take a break', 'Keep going', 'No more today']);
  expect(runtime(profile.database).count).toBe(2);
  await line.getByRole('button', { name: 'Take a break' }).click();
  await expect(focusButton(her)).toBeVisible();
});

test('no check-in shows in quiet hours, but the planned end still does', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env });
  const her = await expand(shell.app);
  const page = await worldAt(shell.app, '/focus');
  await setQuietHours(page, 'now');
  await page.getByRole('button', { name: 'Start 25 minutes' }).click();

  const line = her.getByTestId('focus-line');
  await expect(line.getByRole('button')).toHaveText(['Keep going', 'Take a break']);
  await line.getByRole('button', { name: 'Keep going' }).click();
  // Sixty minutes past the end is 12 seconds; wait for twice that.
  await page.waitForTimeout(HOUR_MS * 2);
  await expect(line).toHaveCount(0);
  expect(runtime(profile.database).count).toBe(0);
  expect(focusState(profile.database).state).toBe('on');
});

test('no check-in shows past the daily limit', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env });
  const her = await expand(shell.app);
  const page = await worldAt(shell.app, '/focus');
  await setQuietHours(page, 'none');
  await page.getByRole('combobox', { name: /At most/ }).selectOption('1');
  await page.getByRole('button', { name: 'Start until i stop' }).click();

  const line = her.getByTestId('focus-line');
  await expect(line.getByRole('button')).toHaveText(['Take a break', 'Keep going', 'No more today'], { timeout: 60_000 });
  await line.getByRole('button', { name: 'Keep going' }).click();
  expect(runtime(profile.database).count).toBe(1);
  // The next would come 60 minutes (12 seconds) later, if the day's one had not been used.
  await page.waitForTimeout(HOUR_MS * 2);
  await expect(line).toHaveCount(0);
  expect(runtime(profile.database).count).toBe(1);
});

test('pausing context leaves the session running, her note without its line, and the log without an entry', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: realMinutes });
  const her = await expand(shell.app);
  const panel = await worldAt(shell.app, '/privacy');
  await panel.getByRole('group', { name: 'Pause context' }).getByRole('button', { name: 'Pause for 1 hour' }).click();
  await expect(panel.getByText(/Context paused until (?:[A-Z][a-z]{2} )?\d/)).toBeVisible();

  await clickTray(shell.app, '90 minutes');
  await expect(chipTime(her)).toContainText('Focus:');
  await say(her, 'Hello there', 'You said: Hello there');
  expect(notes(profile.database).at(-1)).not.toContain('Focus session');
  // Unlike her mode tool, her focus tool is a timer you asked for, so it works while paused.
  await say(her, 'Please start a 50 minute focus', 'Focus started.');
  await say(her, 'Hello once more', 'You said: Hello once more');
  expect(notes(profile.database).at(-1)).not.toContain('Focus session');
  expect(focusState(profile.database).state).toBe('on');
  expect(focusLog(profile.database)).toEqual([]);

  await clickTray(shell.app, 'End focus');
  await expect(focusButton(her)).toBeVisible();
  expect(focusLog(profile.database)).toEqual([]);

  await clickTray(shell.app, 'Resume context');
  await clickTray(shell.app, '90 minutes');
  await say(her, 'Hello after the pause', 'You said: Hello after the pause');
  expect(notes(profile.database).at(-1)).toMatch(/^Focus session: started \d\d:\d\d, 90 minutes, \d+ left\.$/m);
  expect(focusLog(profile.database)).toEqual(['start from tray']);
});

test('a restart keeps the running session and today’s count', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env });
  let her = await expand(shell.app);
  const page = await worldAt(shell.app, '/focus');
  await setQuietHours(page, 'none');
  await page.getByRole('combobox', { name: /At most/ }).selectOption('1');
  await page.getByRole('button', { name: 'Start until i stop' }).click();
  const line = her.getByTestId('focus-line');
  await expect(line.getByRole('button')).toHaveText(['Take a break', 'Keep going', 'No more today'], { timeout: 60_000 });
  await line.getByRole('button', { name: 'Keep going' }).click();
  const before = focusState(profile.database);
  expect(runtime(profile.database).count).toBe(1);

  await shell.close();
  shell = await launchShell({ profile, env });
  her = await expand(shell.app);
  expect(focusState(profile.database)).toEqual(before);
  await expect(chipTime(her)).toHaveText('Focus: Until you stop');
  expect(runtime(profile.database).count).toBe(1);
  // The limit is still used up: no check-in comes at the next hour.
  await her.waitForTimeout(HOUR_MS * 2);
  await expect(her.getByTestId('focus-line')).toHaveCount(0);
  expect(runtime(profile.database).count).toBe(1);
});

test('with her companion hidden and check-ins off, a notification carries the same buttons, and a button answers her line', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env });
  await captureNotices(shell.app, { display: false });
  await clickTray(shell.app, 'Show companion');
  await expect.poll(async () => (await trayEntries(shell!.app)).entries.find((e) => e.label === 'Show companion')?.checked).toBe(false);
  const page = await worldAt(shell.app, '/focus');
  await page.getByRole('switch', { name: 'Check-ins are on' }).click();
  await expect(page.getByRole('switch', { name: 'Check-ins are off' })).not.toBeChecked();

  await clickTray(shell.app, '25 minutes');
  await expect.poll(() => notices(shell!.app).then((n) => n.length), { timeout: 30_000 }).toBe(1);
  expect((await notices(shell.app))[0]).toMatchObject({ title: 'Focus time is up', body: expect.stringContaining('Your time is up'), actions: ['Keep going', 'Take a break'] });
  await pressNotice(shell.app, 0, 1);
  await expect.poll(() => focusState(profile!.database).state).toBe('off');
  expect(focusLog(profile.database)).toEqual(['start from tray', 'end from notice']);
});
