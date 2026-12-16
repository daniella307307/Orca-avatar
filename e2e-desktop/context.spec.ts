import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, worldPage, type Launched, type Profile } from './launch';
import { clickTrayEntry, readTrayMenu } from './tray';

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
const memories = (file: string) => query<{ text: string; kind: string }>(file, 'SELECT text, kind FROM memories ORDER BY id');
const notes = (file: string) => query<{ content: string }>(file, "SELECT content FROM messages WHERE role = 'system' ORDER BY id").map((m) => String(JSON.parse(m.content)));
const shownConversation = (file: string) =>
  query<{ content: string }>(file, 'SELECT content FROM messages WHERE conversation_id = (SELECT id FROM conversations ORDER BY closed_at IS NULL DESC, rowid DESC LIMIT 1) ORDER BY id')
    .map((m) => m.content)
    .join('\n');

const scripted = { ORCA_E2E_ASSISTANT: 'scripted' };

const conversation = (page: Page) => page.getByRole('list', { name: 'Conversation' });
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
  // The same reply can come twice in one chat: wait for one more of it.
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

test('a mode set from the tray shows in the companion and the world, is logged, and reaches her next turn', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const her = await expand(shell.app);
  const world = await worldAt(shell.app, '/muse');
  // A line she says reaches only a page that is already listening.
  await expect(world.getByRole('tab', { name: 'Wardrobe' })).toBeVisible();
  const modeSelect = her.getByRole('combobox', { name: 'Mode' });
  await expect(modeSelect).toHaveValue('none');

  await clickTray(shell.app, 'Coding');
  // Her line goes away after 5 seconds, so it is checked before anything else waits.
  await expect(world.getByTestId('world-said')).toHaveText('Coding mode, got it ✦');
  await expect(modeSelect).toHaveValue('coding');
  await expect(world.getByTestId('world-mode')).toHaveText('Mode: Coding');
  await expect.poll(async () => (await readTrayMenu(pid(shell!.app)))!.entries.find((e) => e.label === 'Coding')?.checked).toBe(true);

  await expect.poll(() => readKv(profile!.database, 'orca.mode')).toContain('"coding"');
  const log = JSON.parse(readKv(profile.database, 'orca.context-log')!) as { value: string; source: string; level: number }[];
  expect(log).toMatchObject([{ level: 0, kind: 'mode', value: 'coding', source: 'tray' }]);
  expect(readKv(profile.database, 'orca.activity.v1')).not.toMatch(/Coding|mode/i);

  const panel = await worldAt(shell.app, '/privacy');
  await expect(panel.getByRole('list', { name: 'Context events' }).getByRole('listitem')).toHaveText([/Mode: Coding, from the tray/]);

  await say(her, 'Hello there', 'You said: Hello there');
  expect(notes(profile.database).at(-1)).toMatch(/\nMode: Coding, since \d\d:\d\d\.$/m);

  await modeSelect.selectOption('studying');
  await expect(panel.getByRole('list', { name: 'Context events' }).getByRole('listitem').first()).toHaveText(/Mode: Studying, from her chat window/);
  await say(her, "I'm relaxing now", 'Noted: relaxing.');
  await expect(modeSelect).toHaveValue('relaxing');
  await expect(panel.getByRole('list', { name: 'Context events' }).getByRole('listitem').first()).toHaveText(/Mode: Relaxing, from telling her/);

  await panel.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(panel.getByText('Nothing yet.')).toBeVisible();
  await expect(modeSelect).toHaveValue('relaxing');
});

test('turning modes off clears the mode and hides every mode control', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const her = await expand(shell.app);
  await clickTray(shell.app, 'Working');
  await expect(her.getByRole('combobox', { name: 'Mode' })).toHaveValue('working');

  const panel = await worldAt(shell.app, '/privacy');
  await panel.getByRole('switch', { name: 'Modes are on' }).click();
  await expect(panel.getByRole('switch', { name: 'Modes are off' })).toBeVisible();
  await expect(her.getByRole('combobox', { name: 'Mode' })).toHaveCount(0);
  await expect(panel.getByRole('combobox', { name: 'Mode' })).toHaveCount(0);
  await expect.poll(async () => (await trayLabels(shell!.app)).includes('Mode')).toBe(false);
  expect(JSON.parse(readKv(profile.database, 'orca.mode')!)).toEqual({ mode: null });

  await say(her, "I'm coding now", 'I couldn’t: They have turned modes off in the privacy panel, so there is no mode to set. Tell them where to turn it back on if they want it.');
  expect(notes(profile.database).at(-1)).not.toContain('Mode:');

  await panel.getByRole('switch', { name: 'Modes are off' }).click();
  await expect(her.getByRole('combobox', { name: 'Mode' })).toHaveValue('none');
});

test('pausing context records nothing and leaves the mode out of her note, and the tray shows the pause', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const her = await expand(shell.app);
  await clickTray(shell.app, 'Coding');
  const panel = await worldAt(shell.app, '/privacy');
  await expect(panel.getByRole('list', { name: 'Context events' }).getByRole('listitem')).toHaveCount(1);

  await panel.getByRole('group', { name: 'Pause context' }).getByRole('button', { name: 'Pause for 1 hour' }).click();
  await expect(panel.getByText(/Context paused until (?:[A-Z][a-z]{2} )?\d/)).toBeVisible();
  await expect.poll(async () => (await trayLabels(shell!.app)).some((l) => /^Context paused until (?:[A-Z][a-z]{2} )?\d/.test(l))).toBe(true);
  expect(await trayLabels(shell.app)).toContain('Resume context');

  await clickTray(shell.app, 'Studying');
  await expect(her.getByRole('combobox', { name: 'Mode' })).toHaveValue('studying');
  await say(her, "I'm working now", 'I couldn’t: They paused context, so ORCA is not noting anything they tell it. Tell them it can be resumed from the privacy panel or the tray.');
  expect(JSON.parse(readKv(profile.database, 'orca.context-log')!)).toHaveLength(1);
  expect(notes(profile.database).at(-1)).not.toContain('Mode:');

  await clickTray(shell.app, 'Resume context');
  await expect(panel.getByRole('group', { name: 'Pause context' })).toBeVisible();
  await expect.poll(async () => (await trayLabels(shell!.app)).some((l) => /paused/.test(l))).toBe(false);
  await say(her, 'Hello again', 'You said: Hello again');
  expect(notes(profile.database).at(-1)).toMatch(/\nMode: Studying, since/);
  expect(JSON.parse(readKv(profile.database, 'orca.context-log')!)).toHaveLength(1);
});

test('activity recording starts off, is turned on from the world, and writes nothing while paused or off', async () => {
  test.setTimeout(240_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const world = await worldAt(shell.app, '/muse');
  const entries = () => (JSON.parse(readKv(profile!.database, 'orca.activity.v1') ?? '{"state":{"entries":[]}}') as { state: { entries: { label: string }[] } }).state.entries.map((e) => e.label);
  const visit = async (name: string) => {
    await world.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
    await world.waitForTimeout(500);
  };
  await visit('Diary');
  expect(entries()).toEqual([]);

  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  await world.getByRole('tab', { name: 'Activity' }).click();
  await expect(world.getByRole('status').filter({ hasText: 'Recording is off.' })).toContainText('on this computer for 14 days');
  await world.getByRole('button', { name: 'Turn on recording' }).click();
  await expect(world.getByRole('button', { name: 'Turn on recording' })).toBeHidden();
  await visit('Diary');
  await expect.poll(entries).toContain('Visited Diary');

  await world.goto('app://orca/privacy', { waitUntil: 'domcontentloaded' });
  await world.getByRole('group', { name: 'Pause activity recording' }).getByRole('button', { name: 'Pause until I resume' }).click();
  await expect(world.getByText('Activity recording paused until you resume.')).toBeVisible();
  const before = entries();
  await expect.poll(async () => (await trayLabels(shell!.app)).includes('Activity recording paused until you resume')).toBe(true);
  await visit('Dreams');
  await visit('Inbox');
  expect(entries()).toEqual(before);

  await world.goto('app://orca/privacy', { waitUntil: 'domcontentloaded' });
  await world.getByRole('button', { name: 'Resume', exact: true }).click();
  await world.getByRole('switch', { name: 'Recording is on' }).click();
  await expect(world.getByRole('switch', { name: 'Recording is off' })).toBeVisible();
  await visit('Diary');
  expect(entries()).toEqual(before);

  await world.goto('app://orca/privacy', { waitUntil: 'domcontentloaded' });
  await world.getByRole('switch', { name: 'Recording is off' }).click();
  await visit('Dreams');
  await expect.poll(entries).toContain('Visited Dreams');
});

test('she remembers through the remember tool, shows each save with Undo, and a memory survives a restart', async () => {
  test.setTimeout(300_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  let her = await expand(shell.app);

  await say(her, 'Remember that I like oat milk', 'Okay, I’ll remember that.');
  const chip = conversation(her).getByText('Remembered: I like oat milk');
  await expect(chip).toBeVisible();
  expect(memories(profile.database)).toEqual([{ text: 'I like oat milk', kind: 'fact' }]);
  expect(notes(profile.database).at(-1)).toContain('Saved memories: none.');

  const world = await worldAt(shell.app, '/muse');
  await world.getByRole('tab', { name: 'Chat' }).click();
  await expect(conversation(world).getByRole('button', { name: 'Undo' })).toBeVisible();
  await conversation(her).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => memories(profile!.database)).toEqual([]);
  await expect(conversation(her).getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(conversation(world).getByText('Removed')).toBeVisible();

  await say(her, 'Remember that I have a cat called Pixel', 'Okay, I’ll remember that.');
  await say(her, 'Remember that I study maths', 'Okay, I’ll remember that.');
  const page = await worldAt(shell.app, '/memory');
  const facts = page.getByRole('region', { name: 'Facts' });
  await expect(facts.getByText('I have a cat called Pixel')).toBeVisible();
  await expect(facts.getByText('I study maths')).toBeVisible();
  await page.getByRole('button', { name: 'Edit: I study maths' }).click();
  await page.getByLabel('Memory text').fill('I study maths and music');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(facts.getByText('I study maths and music')).toBeVisible();
  expect(memories(profile.database).map((m) => m.text)).toEqual(['I have a cat called Pixel', 'I study maths and music']);
  await page.screenshot({ path: shotPath('memory-page.png') });
  // The edit ended the chat, so the old wording is never sent again.
  await expect(conversation(her).getByText('Remembered: I study maths')).toHaveCount(0);

  // This first note of the new conversation lists them, and that list is where she finds the cat's id.
  await say(her, 'forget cat', 'Forgotten.');
  expect(notes(profile.database).at(-1)).toMatch(/\d+: I study maths and music \[fact\]/);
  expect(shownConversation(profile.database)).not.toMatch(/I study maths(?! and music)/);
  expect(memories(profile.database).map((m) => m.text)).toEqual(['I study maths and music']);
  await expect(conversation(her).getByText(/^Forgot memory \d+$/)).toBeVisible();
  const closing = 'Your next message starts a new chat, so what she forgot is not sent again.';
  await expect(conversation(her).getByText(closing)).toBeVisible();
  const chat = await worldAt(shell.app, '/muse');
  await chat.getByRole('tab', { name: 'Chat' }).click();
  await expect(conversation(chat).getByText(closing)).toBeVisible();
  await say(her, 'Hello', 'You said: Hello');
  expect(shownConversation(profile.database)).not.toContain('Pixel');
  await expect(conversation(chat).getByText(closing)).toHaveCount(0);
  await expect(conversation(her).getByText(closing)).toHaveCount(0);
  await worldAt(shell.app, '/memory');

  await page.getByRole('button', { name: 'Delete: I study maths and music' }).click();
  await expect(page.getByText('She has not saved anything yet.')).toBeVisible();
  expect(memories(profile.database)).toEqual([]);

  await say(her, 'Remember that I walk to work', 'Okay, I’ll remember that.');
  expect(shownConversation(profile.database)).not.toContain('maths');
  await shell.close();
  shell = await launchShell({ profile, env: scripted });
  her = await expand(shell.app);
  expect(memories(profile.database)).toEqual([{ text: 'I walk to work', kind: 'fact' }]);
  await her.getByRole('button', { name: 'New chat' }).click();
  await say(her, 'Hello again', 'You said: Hello again');
  expect(notes(profile.database).at(-1)).toMatch(/\d+: I walk to work \[fact\]/);

  const again = await worldAt(shell.app, '/memory');
  await expect(again.getByText('I walk to work')).toBeVisible();
  await again.getByRole('button', { name: 'Forget everything…' }).click();
  await expect(again.getByRole('group', { name: 'Confirm forgetting everything' })).toContainText('cannot be undone');
  expect(memories(profile.database)).toHaveLength(1);
  const alsoChats = again.getByRole('checkbox', { name: 'Also delete all conversations' });
  await expect(alsoChats).not.toBeChecked();
  await alsoChats.check();
  await again.getByRole('button', { name: 'Forget everything', exact: true }).click();
  await expect(again.getByText('She has not saved anything yet.')).toBeFocused();
  expect(memories(profile.database)).toEqual([]);
  await expect.poll(() => query<{ n: number }>(profile!.database, 'SELECT COUNT(*) AS n FROM conversations')[0]!.n).toBe(0);
});

test('with memory paused her remember is refused and her notes list nothing; secrets and health details are refused with the reason', async () => {
  test.setTimeout(300_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const her = await expand(shell.app);
  await say(her, 'Remember that I like tea', 'Okay, I’ll remember that.');

  const page = await worldAt(shell.app, '/memory');
  await page.getByRole('group', { name: 'Pause memory' }).getByRole('button', { name: 'Pause until I resume' }).click();
  await expect(page.getByText('Memory paused until you resume.')).toBeVisible();
  await expect.poll(async () => (await trayLabels(shell!.app)).includes('Memory paused until you resume')).toBe(true);

  await say(her, 'Remember that I like coffee', 'I couldn’t: Memory is paused, so nothing is saved or used until it is resumed.');
  expect(memories(profile.database).map((m) => m.text)).toEqual(['I like tea']);
  expect(notes(profile.database).at(-1)).toContain('Memory is paused');
  // Pausing ended the chat that listed it, so nothing of it is sent while paused.
  expect(shownConversation(profile.database)).not.toContain('tea');

  await clickTray(shell.app, 'Resume memory');
  await expect(page.getByRole('group', { name: 'Pause memory' })).toBeVisible();
  await say(her, 'Remember that I like coffee', 'Okay, I’ll remember that.');
  // Resuming lists them again.
  expect(notes(profile.database).at(-1)).toContain('I like tea');

  await say(her, 'Remember that my wifi password is hunter2', 'I couldn’t: ORCA keeps no passwords, keys or other secrets, so this was not saved.');
  await say(her, 'Remember that I take medication daily', 'I couldn’t: ORCA keeps no health or clinical details, so this was not saved.');
  expect(memories(profile.database).map((m) => m.text)).toEqual(['I like tea', 'I like coffee']);

  // The switch shows main's value, so once it has changed, main has the setting before her window sends.
  const guess = page.getByRole('switch', { name: 'Let her guess my mood' });
  await guess.click();
  await expect(guess).not.toBeChecked();
  await say(her, 'Remember mood: sounded drained', 'I couldn’t: Guessing moods is turned off, so a mood is not saved.');
  expect(notes(profile.database).at(-1)).toContain('Mood guessing is turned off');
  await guess.click();
  await expect(guess).toBeChecked();
  await say(her, 'Remember mood: sounded drained', 'Okay, I’ll remember that.');
  await expect(page.getByRole('region', { name: 'Moods she guessed' }).getByText('Sounded drained')).toBeVisible();
});

test('the privacy panel says what is collected, and its screenshot reads well', async () => {
  test.setTimeout(120_000);
  profile = createProfile();
  shell = await launchShell({ profile, env: scripted });
  const page = await worldAt(shell.app, '/privacy');
  await expect(page.getByText('ORCA never reads:')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Tell her the kind of app I am in' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Let VS Code send me text' })).not.toBeChecked();
  await page.getByRole('main').getByRole('link', { name: 'Memory', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Her memories' })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Level 0: Modes' })).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 1500 });
  await page.screenshot({ path: shotPath('privacy-panel.png'), fullPage: true });
});

function shotPath(name: string): string {
  const dir = process.env['ORCA_E2E_SHOTS'] ?? path.join(process.env['TMPDIR'] ?? '/tmp', 'orca-context-shots');
  mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}
