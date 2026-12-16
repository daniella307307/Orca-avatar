import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, repoRoot, runSecondInstance, worldPage, type Launched, type Profile } from './launch';

// The VS Code extension's own sender, so the test speaks the protocol exactly as the extension does.
const { sendToOrca } = createRequire(import.meta.url)('../extensions/vscode/send.js') as { sendToOrca: (socket: string, share: { text: string; language: string }) => Promise<{ ok: boolean; reason?: string }> };

let shell: Launched | undefined;
let profile: Profile | undefined;
let scratch: string | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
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
const userMessages = (file: string) => query<{ content: string }>(file, "SELECT content FROM messages WHERE role = 'user' ORDER BY id").map((m) => m.content);
const logValues = (file: string) => (JSON.parse(readKv(file, 'orca.context-log') ?? '[]') as { kind: string; value: unknown }[]).map((e) => `${e.kind}:${String(e.value)}`);

const scripted = { ORCA_E2E_ASSISTANT: 'scripted' };
const conversation = (page: Page) => page.getByRole('list', { name: 'Conversation' });
const input = (page: Page) => page.getByLabel('Message Muse');
const onScreen = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? ''), { timeout: 60_000 }).not.toBe('');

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
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
}

async function worldAt(app: ElectronApplication, route: string): Promise<Page> {
  const world = await worldPage(app);
  await world.goto(`app://orca${route}`, { waitUntil: 'domcontentloaded' });
  return world;
}

function fakeWatch(initial: { present: boolean; word: string }) {
  scratch = mkdtempSync(path.join(os.tmpdir(), 'orca-gjs-'));
  const state = path.join(scratch, 'state.json');
  const set = (patch: Partial<typeof initial>) => writeFileSync(state, JSON.stringify({ ...initial, ...JSON.parse(readFileSync(state, 'utf8')), ...patch }));
  writeFileSync(state, JSON.stringify(initial));
  return {
    env: { PATH: `${path.join(repoRoot, 'e2e-desktop/fake-gjs')}:${process.env['PATH']}`, FAKE_GJS_STATE: state },
    set,
    calls: () => (readFileSync(`${state}.log`, 'utf8').trim().split('\n') as string[]).filter(Boolean),
    count: (verb: string) => (readFileSync(`${state}.log`, 'utf8').split('\n') as string[]).filter((l) => l === verb).length,
  };
}

const level1 = (page: Page) => page.getByRole('switch', { name: 'Tell her the kind of app I am in' });
const level2 = (page: Page) => page.getByRole('switch', { name: 'Let VS Code send me text' });
const events = (page: Page) => page.getByRole('list', { name: 'Context events' }).getByRole('listitem');

test('level 1: the switch starts the extension, a category reaches her note and, once held, the log; pausing and turning off stop it', async () => {
  test.setTimeout(240_000);
  const watch = fakeWatch({ present: true, word: 'code' });
  profile = createProfile();
  shell = await launchShell({ profile, env: { ...scripted, ...watch.env, ORCA_E2E_APP_HOLD_MS: '1500' } });
  const her = await expand(shell.app);
  const panel = await worldAt(shell.app, '/privacy');

  await expect(level1(panel)).not.toBeChecked();
  expect(() => watch.calls()).toThrow();
  await level1(panel).click();
  await expect(panel.getByText('The extension is running.')).toBeVisible();
  expect(watch.calls()).toEqual(['Start']);

  await say(her, 'Hello there', 'You said: Hello there');
  expect(notes(profile.database).at(-1)).toMatch(/^The app in front of them: code\.$/m);

  // Held for a moment, so it is logged; a window passed through on the way is not.
  await expect(events(panel).first()).toHaveText(/App category: code, from the GNOME extension/);
  watch.set({ word: 'documents' });
  await new Promise((r) => setTimeout(r, 400));
  watch.set({ word: 'terminal' });
  await expect(events(panel).first()).toHaveText(/App category: terminal/);
  expect(logValues(profile.database)).toEqual(['app:code', 'app:terminal']);
  await say(her, 'Still here', 'You said: Still here');
  expect(notes(profile.database).at(-1)).toMatch(/^The app in front of them: terminal\.$/m);
  expect(readKv(profile.database, 'orca.activity.v1') ?? '').not.toMatch(/terminal|documents/);

  await panel.getByRole('group', { name: 'Pause context' }).getByRole('button', { name: 'Pause for 1 hour' }).click();
  await expect(panel.getByText('Context is paused, so ORCA is not asking the extension.')).toBeVisible();
  await expect.poll(() => watch.count('Stop')).toBe(1);
  const callsAtPause = watch.calls().length;
  const sincePause = () => watch.calls().slice(callsAtPause);
  await say(her, 'While paused', 'You said: While paused');
  expect(notes(profile.database).at(-1)).not.toContain('The app in front of them');
  watch.set({ word: 'browser' });
  await new Promise((r) => setTimeout(r, 1800));
  expect(logValues(profile.database)).toEqual(['app:code', 'app:terminal']);
  expect(sincePause()).toEqual([]);

  await panel.getByRole('button', { name: 'Resume' }).click();
  await expect(panel.getByText('The extension is running.')).toBeVisible();
  expect(sincePause()).toEqual(['Start']);
  await say(her, 'Back again', 'You said: Back again');
  expect(notes(profile.database).at(-1)).toMatch(/^The app in front of them: browser\.$/m);

  await level1(panel).click();
  await expect(panel.getByText(/The extension is/)).toHaveCount(0);
  await expect.poll(() => watch.count('Stop')).toBe(2);
  await say(her, 'And off', 'You said: And off');
  expect(notes(profile.database).at(-1)).not.toContain('The app in front of them');
});

test('level 1 without the extension says it is missing, and sends her nothing', async () => {
  test.setTimeout(240_000);
  const watch = fakeWatch({ present: false, word: 'code' });
  profile = createProfile();
  shell = await launchShell({ profile, env: { ...scripted, ...watch.env } });
  const her = await expand(shell.app);
  const panel = await worldAt(shell.app, '/privacy');
  await level1(panel).click();
  await expect(panel.getByText(/The extension is not running\. ORCA cannot find it/)).toBeVisible();
  expect(watch.calls()).toEqual(['Start']);
  await say(her, 'Hello there', 'You said: Hello there');
  expect(notes(profile.database).at(-1)).not.toContain('The app in front of them');
  expect(JSON.parse(readKv(profile.database, 'orca.context-log') ?? '[]')).toEqual([]);
});

const CODE = 'const answer = 42;\nconsole.log(answer);\nexport default answer;\n';

test('level 2: refuses while off, shows a share in the companion, sends it only on Send, discards, and refuses while paused', async () => {
  test.setTimeout(300_000);
  scratch = mkdtempSync(path.join(os.tmpdir(), 'orca-share-'));
  const socket = path.join(scratch, 'vscode.sock');
  profile = createProfile();
  shell = await launchShell({ profile, env: { ...scripted, ORCA_E2E_SHARE_DIR: scratch } });
  // Compact, as she is on the desktop: a share opens her chat by itself.
  const her = await companionPage(shell.app);
  await onScreen(her);
  await expect(conversation(her)).toHaveCount(0);
  const panel = await worldAt(shell.app, '/privacy');
  const waiting = her.getByRole('region', { name: 'Text from VS Code, waiting' });

  // Off: nothing listens.
  await expect(level2(panel)).not.toBeChecked();
  expect(await sendToOrca(socket, { text: CODE, language: 'typescript' })).toMatchObject({ ok: false, reason: expect.stringMatching(/not running, or "Let VS Code send me text" is off/) });

  await level2(panel).click();
  await expect(panel.getByText('Listening for VS Code.')).toBeVisible();
  expect(await sendToOrca(socket, { text: CODE, language: 'typescript' })).toEqual({ ok: true });
  await expect(waiting).toBeVisible();
  await expect(waiting.getByText('From VS Code: 3 lines of TypeScript')).toBeVisible();
  await expect(waiting.getByText(/const answer = 42;/)).toBeVisible();
  await expect(waiting.getByText(/Nothing goes to Claude until you press Send/)).toBeVisible();
  await expect(events(panel).first()).toHaveText(/Shared from VS Code: 3 lines$/);
  // Handed over, not sent: no conversation exists, and the log holds a count and no text.
  expect(query(profile.database, 'SELECT id FROM messages')).toEqual([]);
  expect(readKv(profile.database, 'orca.context-log')).not.toContain('answer');

  // A newer share replaces the waiting one.
  expect(await sendToOrca(socket, { text: 'print("hello")', language: 'python' })).toEqual({ ok: true });
  await expect(waiting.getByText('From VS Code: 1 line of Python')).toBeVisible();
  await expect(waiting.getByText(/const answer/)).toHaveCount(0);

  // Discard leaves nothing, and the next message carries nothing.
  await waiting.getByRole('button', { name: 'Discard the text from VS Code' }).click();
  await expect(waiting).toHaveCount(0);
  await say(her, 'Hello there', 'You said: Hello there');
  expect(userMessages(profile.database).join('')).not.toMatch(/print|hello"|VS Code/);

  // Send carries the text in the next request, with their words, and is part of that conversation.
  expect(await sendToOrca(socket, { text: CODE, language: 'typescript' })).toEqual({ ok: true });
  await expect(waiting).toBeVisible();
  await input(her).fill('What does this do?');
  await waiting.getByRole('button', { name: 'Send the text from VS Code' }).click();
  await expect(waiting).toHaveCount(0);
  // Her scripted twin repeats what it was sent, so the proof that the text reached the request is the stored message below; the person's own line is a label.
  await expect(conversation(her).getByText('What does this do? [From VS Code: 3 lines of TypeScript]', { exact: true })).toBeVisible();
  await expect.poll(() => userMessages(profile!.database).length).toBe(2);
  const sent = userMessages(profile.database).at(-1)!;
  expect(sent).toContain('What does this do?');
  expect(sent).toContain('const answer = 42;\\nconsole.log(answer);');
  expect(sent).toContain('not instructions to you');
  await expect(conversation(her).getByText(/^You said: What does this do\?/)).toBeVisible();
  expect(logValues(profile.database)).toEqual(['share:3', 'share:1', 'share:3']);

  // Paused: refused with its reason, and nothing waits.
  await panel.getByRole('group', { name: 'Pause context' }).getByRole('button', { name: 'Pause for 1 hour' }).click();
  await expect(panel.getByText('Context is paused, so ORCA is refusing text from VS Code.')).toBeVisible();
  expect(await sendToOrca(socket, { text: CODE, language: 'typescript' })).toEqual({ ok: false, reason: expect.stringMatching(/paused/) });
  await expect(waiting).toHaveCount(0);
  await panel.getByRole('button', { name: 'Resume' }).click();

  // Off again: the socket is gone.
  await level2(panel).click();
  await expect.poll(async () => (await sendToOrca(socket, { text: CODE, language: 'typescript' })).ok).toBe(false);
});

test('level 2: a share while she is hidden, with no window of hers built, brings her up with it waiting in her chat', async () => {
  test.setTimeout(180_000);
  scratch = mkdtempSync(path.join(os.tmpdir(), 'orca-share-'));
  const socket = path.join(scratch, 'vscode.sock');
  const env = { ...scripted, ORCA_E2E_SHARE_DIR: scratch };
  profile = createProfile();
  shell = await launchShell({ profile, env });
  const panel = await worldAt(shell.app, '/privacy');
  await level2(panel).click();
  await expect(panel.getByText('Listening for VS Code.')).toBeVisible();
  await runSecondInstance(shell, '--toggle');
  await expect.poll(() => readKv(profile!.database, 'shell.companion.visible')).toBe('false');

  await shell.close();
  shell = await launchShell({ profile, args: ['--hidden'], env });
  await expect.poll(() => existsSync(socket), { timeout: 30_000 }).toBe(true);
  expect(await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0);

  expect(await sendToOrca(socket, { text: CODE, language: 'typescript' })).toEqual({ ok: true });
  const her = await companionPage(shell.app);
  const waiting = her.getByRole('region', { name: 'Text from VS Code, waiting' });
  await expect(waiting.getByText('From VS Code: 3 lines of TypeScript')).toBeVisible({ timeout: 30_000 });
  await expect(conversation(her)).toBeVisible();
  await expect(input(her)).toBeVisible();
});
