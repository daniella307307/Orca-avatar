import { expect, test, type ElectronApplication } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { OrcaBridge, Reminder } from '../src/platform/contract';
import { createProfile, launchShell, worldCount, worldPage, type Launched, type Profile } from './launch';
import { captureNotices, notices, pressNotice, watchNotifications } from './notifications';

/** Every notification these tests send says this and nothing else personal. */
const TEXT = 'ORCA test reminder';

let shell: Launched | undefined;
let profile: Profile | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
});

function withDb<T>(file: string, run: (db: DatabaseSync) => T, readOnly = true): T {
  const db = new DatabaseSync(file, { readOnly });
  try {
    return run(db);
  } finally {
    db.close();
  }
}
interface Row {
  id: string;
  text: string;
  due_at: number;
  fired_at: number | null;
  state: string;
}
const reminderRows = (file: string): Row[] => withDb(file, (db) => db.prepare('SELECT * FROM reminders ORDER BY created_at').all() as unknown as Row[]);
const readKv = (file: string, key: string): string | null =>
  withDb(file, (db) => (db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null);
const inbox = (file: string): { title: string; body: string; category: string }[] => JSON.parse(readKv(file, 'orca.notifications.v1') ?? '{"state":{"items":[]}}').state.items;

const windowCount = (app: ElectronApplication): Promise<number> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

const runSecondInstance = (l: Launched, ...extra: string[]): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const { command, args, env } = l.secondInstance(...extra);
    const child = spawn(command, args, { env, stdio: 'ignore' });
    const timer = setTimeout(() => (child.kill('SIGTERM'), reject(new Error('second instance did not exit'))), 30_000);
    child.on('exit', (code) => (clearTimeout(timer), resolve(code)));
  });

/** What a `datetime-local` input holds for `t`, in this machine's zone (the app's too). */
const localInput = (t: number): string => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

test('a reminder made in the inbox fires after a restart with every window closed, as ORCA, and the world shows it when it reopens', async () => {
  test.setTimeout(330_000);
  profile = createProfile();
  shell = await launchShell({ profile });
  const world = await worldPage(shell.app);
  await world.goto('app://orca/inbox', { waitUntil: 'domcontentloaded' });

  // The picker has minute precision: due at the start of a minute between one and two minutes from now.
  const due = Math.floor((Date.now() + 120_000) / 60_000) * 60_000;
  await world.getByLabel('Remind me to…').fill(TEXT);
  await world.getByLabel('Or at a time').fill(localInput(due));
  await world.getByRole('button', { name: 'Add at this time' }).click();
  await expect(world.getByRole('list', { name: 'Upcoming reminders' }).getByText(TEXT)).toBeVisible();
  expect(reminderRows(profile.database)).toEqual([expect.objectContaining({ text: TEXT, due_at: due, fired_at: null, state: 'pending' })]);

  // Hide her, so the restart below has no window at all: main and the tray only.
  await runSecondInstance(shell, '--toggle');
  await expect.poll(() => readKv(profile!.database, 'shell.companion.visible')).toBe('false');
  await shell.close();

  const bus = await watchNotifications(TEXT);
  try {
    shell = await launchShell({ profile, args: ['--hidden'] });
    await captureNotices(shell.app, { display: true });
    expect(Date.now()).toBeLessThan(due);
    expect(await windowCount(shell.app)).toBe(0);

    await expect
      .poll(() => notices(shell!.app), { timeout: due - Date.now() + 30_000, intervals: [250] })
      .toEqual([{ title: 'Reminder', body: TEXT, actions: ['Snooze 10 min', 'Done'], shown: true }]);
    expect(await windowCount(shell.app)).toBe(0);
    // What the desktop's notification service received: attributed to ORCA, not Electron.
    await expect.poll(() => bus.calls()).toEqual([{ appName: 'ORCA', summary: 'Reminder', body: TEXT, actions: ['Snooze 10 min', 'Done'], desktopEntry: 'com.orca.app' }]);
  } finally {
    bus.stop();
  }
  const [row] = reminderRows(profile.database);
  expect(row?.state).toBe('fired');
  expect((row?.fired_at ?? 0) - due).toBeGreaterThanOrEqual(0);
  expect((row?.fired_at ?? 0) - due).toBeLessThan(2000);
  expect(inbox(profile.database)[0]).toMatchObject({ category: 'reminder', title: 'Reminder', body: TEXT });

  // Opening the world later: she says her line (held while no window was on screen), and the inbox has the entry.
  expect(await runSecondInstance(shell)).toBe(0);
  const reopened = await worldPage(shell.app);
  await expect(reopened.getByText('Psst, you have a reminder.')).toBeVisible({ timeout: 90_000 });
  await reopened.goto('app://orca/inbox', { waitUntil: 'domcontentloaded' });
  await expect(reopened.getByRole('listitem').filter({ hasText: TEXT })).toHaveCount(1);
  await expect(reopened.getByText('No reminders waiting.')).toBeVisible();
});

test('a reminder that came due while ORCA was closed fires once at the next start, marked late', async () => {
  profile = createProfile();
  shell = await launchShell({ profile, args: ['--hidden'] });
  await expect.poll(() => existsSync(profile!.database)).toBe(true);
  // Startup has written its first row: the schema is in place.
  await expect.poll(() => readKv(profile!.database, 'shell.companion.visible')).toBe('true');
  await shell.close();

  const due = Date.now() - 10 * 60_000;
  withDb(
    profile.database,
    (db) => {
      db.prepare("INSERT INTO reminders (id, text, due_at, created_at, fired_at, state) VALUES ('missed', ?, ?, ?, NULL, 'pending')").run(TEXT, due, due - 60_000);
      db.prepare("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES ('shell.companion.visible', 'false', 0)").run();
    },
    false,
  );

  const bus = await watchNotifications(TEXT);
  try {
    shell = await launchShell({ profile, args: ['--hidden'] });
    await expect.poll(() => bus.calls(), { timeout: 30_000 }).toHaveLength(1);
    const [call] = bus.calls();
    expect(call).toMatchObject({ appName: 'ORCA', body: TEXT, desktopEntry: 'com.orca.app' });
    expect(call?.summary).toMatch(/^Late reminder, due /);
    await expect.poll(() => reminderRows(profile!.database)[0]?.state).toBe('fired');
    // The inbox entry is written after the notification, and the desktop's Notify call returns only when the shell answers.
    await expect.poll(() => inbox(profile!.database).filter((n) => n.body === TEXT).map((n) => n.title)).toEqual([call?.summary]);

    // Another restart does not fire it again.
    await shell.close();
    shell = await launchShell({ profile, args: ['--hidden'] });
    expect(await shell.app.evaluate(({ app }) => app.getName())).toBe('ORCA');
    await new Promise((r) => setTimeout(r, 4000));
    expect(bus.calls()).toHaveLength(1);
    expect(inbox(profile.database).filter((n) => n.body === TEXT)).toHaveLength(1);
  } finally {
    bus.stop();
  }
});

test('Snooze and Done from the notification, and its click opens the inbox', async () => {
  shell = await launchShell();
  const { app } = shell;
  const world = await worldPage(app);
  await world.goto('app://orca/inbox', { waitUntil: 'domcontentloaded' });
  // Kept off the desktop: this test sends the clicks itself.
  await captureNotices(app, { display: false });
  const add = (text: string, inMs: number) =>
    world.evaluate(([text, inMs]) => (window as unknown as { orca: OrcaBridge }).orca.reminders.add({ text, dueAt: Date.now() + inMs }), [text, inMs] as const);
  const list = () => world.evaluate(() => (window as unknown as { orca: OrcaBridge }).orca.reminders.list()) as Promise<Reminder[]>;
  expect((await add(`${TEXT} 1`, 300)).ok).toBe(true);
  await expect.poll(() => notices(app).then((n) => n.map((x) => x.body))).toEqual([`${TEXT} 1`]);
  expect((await add(`${TEXT} 2`, 300)).ok).toBe(true);
  await expect.poll(() => notices(app).then((n) => n.map((x) => x.body))).toEqual([`${TEXT} 1`, `${TEXT} 2`]);

  // Snooze 10 min: it waits again, ten minutes from the press, and the open inbox lists it.
  const pressed = Date.now();
  await pressNotice(app, 0, 0);
  const [snoozed] = await list();
  expect(snoozed?.text).toBe(`${TEXT} 1`);
  expect((snoozed?.dueAt ?? 0) - pressed).toBeGreaterThanOrEqual(10 * 60_000 - 1000);
  expect((snoozed?.dueAt ?? 0) - pressed).toBeLessThan(10 * 60_000 + 5000);
  await expect(world.getByRole('list', { name: 'Upcoming reminders' }).getByText(`${TEXT} 1`)).toBeVisible();

  // Done: recorded, and not listed.
  await pressNotice(app, 1, 1);
  await expect.poll(async () => reminderRows(shell!.profile.database).map((r) => `${r.text}: ${r.state}`)).toEqual([`${TEXT} 1: pending`, `${TEXT} 2: done`]);

  // A click opens the inbox: the open world changes page without reloading...
  await world.goto('app://orca/', { waitUntil: 'domcontentloaded' });
  await pressNotice(app, 1, 'click');
  await expect.poll(() => world.url()).toBe('app://orca/inbox');
  // ...and with the world closed, a new one opens on it.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.getTitle() !== 'ORCA companion').forEach((w) => w.close()));
  await expect.poll(() => worldCount(app)).toBe(0);
  await pressNotice(app, 1, 'click');
  const fresh = await worldPage(app);
  await expect.poll(() => fresh.url()).toBe('app://orca/inbox');
  // ...and a click right after the world was opened elsewhere, while it is still loading, lands there too.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.getTitle() !== 'ORCA companion').forEach((w) => w.close()));
  await expect.poll(() => worldCount(app)).toBe(0);
  await app.evaluate(({ app: electronApp }) => {
    electronApp.emit('second-instance', {}, []);
    (globalThis as unknown as { __noticeObjects: Electron.Notification[] }).__noticeObjects[1]?.emit('click', {});
  });
  const loading = await worldPage(app);
  await expect.poll(() => loading.url(), { timeout: 15_000 }).toBe('app://orca/inbox');
});
