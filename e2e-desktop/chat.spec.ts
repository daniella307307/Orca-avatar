import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, repoRoot, worldPage, type Launched, type Profile } from './launch';

/** A made-up key in the real shape. Never a real credential. */
const FAKE_KEY = 'sk-ant-test-0000-not-a-real-key-ABCDEFGH';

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
const count = (file: string, table: string) => query<{ n: number }>(file, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n;
const readKv = (file: string, key: string) => query<{ value: string }>(file, `SELECT value FROM kv WHERE key = '${key}'`)[0]?.value ?? null;

/** Her window's bounds, from main. */
const companionBounds = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')!.getBounds());

/** She answers from the e2e script: nothing goes to Anthropic. */
const scripted = { ORCA_E2E_ASSISTANT: 'scripted' };

const conversation = (page: Page) => page.getByRole('list', { name: 'Conversation' });
const lines = (page: Page) => conversation(page).locator('li').allTextContents();
const input = (page: Page) => page.getByLabel('Message Muse');

/** She is on screen: her rig has rendered at least once. */
const onScreen = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? ''), { timeout: 60_000 }).not.toBe('');

async function expand(app: ElectronApplication): Promise<Page> {
  const page = await companionPage(app);
  await page.getByRole('button', { name: 'Chat with Muse' }).click();
  await expect(conversation(page)).toBeVisible();
  // Her startup greeting starts at her first render and outranks her thinking pose. Once she is on screen
  // it has started, if it is due, so `say` waits it out instead of sending into it.
  await onScreen(page);
  return page;
}

async function say(page: Page, text: string, reply: string) {
  // A one-shot performance (her startup greeting, a notice) outranks thinking, so let it finish first.
  await expect(page.locator('main')).not.toHaveAttribute('data-state', /^(greeting|exploring|interacting|notification|celebrating)$/, { timeout: 30_000 });
  // Her thinking pose shows while the turn runs: watched for from before the message is sent.
  const thinking = page.waitForSelector('main[data-state="thinking"]', { timeout: 10_000 });
  await input(page).fill(text);
  await input(page).press('Enter');
  await thinking;
  await expect(conversation(page).getByText(reply, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
}

async function sendPaddedAndGetBackTrimmed(page: Page, text: string) {
  await input(page).fill(` ${text} `);
  await input(page).press('Enter');
  await expect(input(page)).toHaveValue(text);
}

test('she chats in the expanded companion, sets a reminder with a tool, and the chat survives a restart; New chat and Delete all', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const compact = await (async () => {
    await companionPage(shell!.app);
    return companionBounds(shell!.app);
  })();
  expect(compact).toMatchObject({ width: 220, height: 340 });

  let page = await expand(shell.app);
  const open = await companionBounds(shell.app);
  expect(open).toMatchObject({ width: 380, height: 600 });
  // It grew up and to the left from her corner.
  expect(open.x + open.width).toBe(compact.x + compact.width);
  expect(open.y + open.height).toBe(compact.y + compact.height);
  await expect(
    page.getByText(
      'Sent to Anthropic’s Claude: the chat so far with any text you send from VS Code and its language, ORCA’s instructions for her, what her tools read or change, and a note with the time and time zone, her name and yours if you set one, your mode and since when, any focus session you started, the kind of app in front of you if you turned that on, your memories, whether you spoke aloud, and whether memory is paused or mood guessing is off. Nothing else goes to Claude. History stays on this computer.',
    ),
  ).toBeVisible();

  // Three turns, the second one a tool call.
  await say(page, 'Hello there', 'You said: Hello there');
  await say(page, 'Please remind me to stretch', 'Done. It’s in your Inbox.');
  await expect(conversation(page).getByText(/^Reminder set for .+: Stretch$/)).toBeVisible();
  await say(page, 'Thanks!', 'You said: Thanks!');
  expect(await lines(page)).toEqual([
    'Hello there',
    'You said: Hello there',
    'Please remind me to stretch',
    'On it.',
    expect.stringMatching(/^Reminder set for .+: Stretch$/),
    'Done. It’s in your Inbox.',
    'Thanks!',
    'You said: Thanks!',
  ]);

  // The reminder is a real one: the Inbox lists it.
  const world = await worldPage(shell.app);
  await world.goto('app://orca/inbox', { waitUntil: 'domcontentloaded' });
  await expect(world.getByRole('list', { name: 'Upcoming reminders' }).getByText('Stretch')).toBeVisible();

  // Stored: one conversation, three turns, every message with its role.
  const db = profile.database;
  expect(count(db, 'conversations')).toBe(1);
  expect(query<{ outcome: string; requests: number }>(db, 'SELECT outcome, requests FROM turns ORDER BY id')).toEqual([
    { outcome: 'done', requests: 1 },
    { outcome: 'done', requests: 2 },
    { outcome: 'done', requests: 1 },
  ]);
  expect(query<{ role: string }>(db, 'SELECT role FROM messages ORDER BY id').map((m) => m.role)).toEqual(
    ['user', 'system', 'assistant', 'user', 'system', 'assistant', 'user', 'assistant', 'user', 'system', 'assistant'],
  );

  // Collapsing puts her back where she was; the remembered position is the compact one throughout.
  await page.getByRole('button', { name: 'Back to Muse' }).click();
  await expect(page.getByRole('button', { name: 'Chat with Muse' })).toBeVisible();
  expect(await companionBounds(shell.app)).toEqual(compact);
  await expect.poll(() => JSON.parse(readKv(db, 'shell.companion.position') ?? 'null')).toEqual({ x: compact.x, y: compact.y });

  // The stats script reads the turns back.
  const stats = execFileSync(process.execPath, [path.join(repoRoot, 'desktop/tools/assistant-stats.mjs'), `--db=${db}`], { encoding: 'utf8' });
  expect(stats).toContain('1 conversation(s), 11 message(s), 3 turn(s).');
  expect(stats).toContain('Outcomes: done 3.');

  // After a restart the conversation is there.
  await shell.close();
  shell = await launchShell({ profile, env: scripted });
  page = await expand(shell.app);
  await expect(conversation(page).getByText('You said: Thanks!', { exact: true })).toBeVisible();
  expect(await lines(page)).toHaveLength(8);

  // New chat: an empty chat, and the next message starts a second conversation.
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(conversation(page).getByText('Say hi to Muse.')).toBeVisible();
  await say(page, 'Fresh start', 'You said: Fresh start');
  expect(await lines(page)).toEqual(['Fresh start', 'You said: Fresh start']);
  expect(count(db, 'conversations')).toBe(2);

  // Delete all, after its confirmation: nothing left on disk.
  await page.getByRole('button', { name: 'Chat settings' }).click();
  await expect(page.getByTestId('credential-source')).toHaveText('Test mode: replies come from a script, and nothing is sent to Anthropic.');
  await page.getByRole('button', { name: 'Delete all conversations' }).click();
  await page.getByRole('button', { name: 'Delete all', exact: true }).click();
  await expect(page.getByText('All conversations deleted.')).toBeVisible();
  for (const table of ['conversations', 'turns', 'messages']) expect(count(db, table)).toBe(0);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(conversation(page).getByText('Say hi to Muse.')).toBeVisible();
});

test('"Show me my room" opens the world window on her room, and its Chat tab holds the same conversation', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const her = await expand(shell.app);
  const world = await worldPage(shell.app);
  expect(world.url()).not.toMatch(/\/muse$/);

  await say(her, 'Show me my room', 'Here it is.');
  expect(await lines(her)).toEqual(['Show me my room', 'Opening it.', 'Opened your twin’s world', 'Here it is.']);
  await expect.poll(() => world.url()).toBe('app://orca/muse');
  await expect(world.getByRole('tab', { name: 'Wardrobe' })).toHaveAttribute('aria-selected', 'true');

  // Both windows show one conversation: what she said from the companion is there, and what is sent from the world reaches her page.
  await world.getByRole('tab', { name: 'Chat' }).click();
  await expect(world.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
  await expect(conversation(world).getByText('Here it is.', { exact: true })).toBeVisible();
  expect(await lines(world)).toEqual(await lines(her));

  await input(world).fill('Hello from the world');
  await input(world).press('Enter');
  await expect(conversation(world).getByText('You said: Hello from the world', { exact: true })).toBeVisible();
  await expect(conversation(her).getByText('You said: Hello from the world', { exact: true })).toBeVisible();
  expect(await lines(world)).toEqual(await lines(her));
});

test('"Try on Mini handbag" puts the handbag on her in the world window and on the companion', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const her = await expand(shell.app);
  const world = await worldPage(shell.app);
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  const worn = (page: Page) => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? '');
  await expect.poll(() => worn(world), { timeout: 60_000 }).not.toBe('');
  expect(await worn(world)).not.toContain('builtin/mini-handbag');
  expect(await worn(her)).not.toContain('builtin/mini-handbag');

  await say(her, 'Try on Mini handbag', 'Wearing it.');
  expect(await lines(her)).toEqual(['Try on Mini handbag', 'Okay.', 'Put on Mini handbag', 'Wearing it.']);
  await expect.poll(() => worn(world)).toContain('builtin/mini-handbag');
  await expect.poll(() => worn(her)).toContain('builtin/mini-handbag');
  await expect(world.getByRole('list', { name: 'Pieces', exact: true }).getByRole('button', { name: 'Mini handbag', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('retention deletes an old conversation when the machine wakes, with no chat', async () => {
  profile = createProfile();
  shell = await launchShell({ profile });
  // Her window is up, so main has opened the database and pruned once at startup.
  await companionPage(shell.app);
  const db = new DatabaseSync(profile.database);
  try {
    db.prepare(`INSERT INTO conversations (id, started_at, last_at, persona_version, prefix_hash, model) VALUES ('long-ago', 0, 0, '2', 'h', 'claude-opus-5-5')`).run();
  } finally {
    db.close();
  }
  expect(count(profile.database, 'conversations')).toBe(1);
  await shell.app.evaluate(({ powerMonitor }) => void powerMonitor.emit('resume'));
  await expect.poll(() => count(profile!.database, 'conversations')).toBe(0);
});

test('without Claude access she says how to set it up, and a key is refused without a keyring', async () => {
  profile = createProfile();
  shell = await launchShell({ profile });
  const page = await expand(shell.app);
  await expect(input(page)).toBeFocused();

  const world = await worldPage(shell.app);
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  await world.getByRole('tab', { name: 'Chat' }).click();
  await sendPaddedAndGetBackTrimmed(world, 'Hi from the world');
  await expect(page.getByText('I’d love to chat, but I can’t reach Claude yet.')).toBeVisible();
  await expect(page.getByText(/Chat needs Claude access/)).toBeVisible();
  await expect(input(page)).toHaveValue('');

  // Nothing was kept: the message is back in the input, every time, and no conversation was stored.
  await sendPaddedAndGetBackTrimmed(page, 'Hi');
  await sendPaddedAndGetBackTrimmed(page, 'Hi');
  expect(count(profile.database, 'conversations')).toBe(0);

  await page.getByRole('button', { name: 'Open chat settings' }).click();
  await expect(page.getByTestId('credential-source')).toHaveText(/^Not set up yet/);
  // These runs use --password-store=basic: no real keyring, so ORCA will not store a key.
  await expect(page.getByText(/no keyring ORCA can encrypt a key with/).first()).toBeVisible();
  await page.getByLabel('API key').fill(FAKE_KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByRole('status').filter({ hasText: /no keyring ORCA can encrypt a key with/ })).toBeVisible();
  await expect(page.getByLabel('API key')).toHaveValue('');
  expect(readKv(profile.database, 'shell.assistant.key')).toBeNull();

  // The key is nowhere on disk: not in the database, its WAL, or the browser profile.
  await shell.close();
  shell = undefined;
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of files(profile.root)) expect(readFileSync(file).includes(FAKE_KEY), file).toBe(false);
});
