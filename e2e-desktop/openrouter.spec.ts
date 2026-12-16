import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, worldPage, type Launched, type Profile } from './launch';

/** A made-up OpenRouter key. Never a real credential. */
const FAKE_KEY = 'sk-or-v1-e2e-0000-not-a-real-key-QWERTYUIOP';

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: { readonly model?: string; readonly user?: unknown; readonly messages?: readonly { readonly role: string; readonly content?: string }[] } | null;
}

const sse = (chunk: unknown) => `data: ${JSON.stringify(chunk)}\n\n`;
const text = (content: string) => sse({ choices: [{ index: 0, delta: { content }, finish_reason: null }] });
const toolPart = (part: Record<string, unknown>) => sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...part }] }, finish_reason: null }] });
const finish = (reason: string) => sse({ choices: [{ index: 0, delta: {}, finish_reason: reason }], usage: { prompt_tokens: 900, completion_tokens: 12 } });

/**
 * A local stand-in for OpenRouter, so the app never reaches the real host. Its free list has one model
 * that takes tools. Asked to try something on, the model calls `try_item`, its arguments split across
 * chunks between keep-alive lines; given the tool's result, it answers from it.
 */
async function fakeOpenRouter(): Promise<{ readonly url: string; readonly seen: Seen[]; readonly close: () => Promise<void> }> {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (part: Buffer) => (raw += part.toString()));
    req.on('end', () => {
      const body = raw ? (JSON.parse(raw) as Seen['body']) : null;
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      if (req.method === 'GET' && req.url === '/api/v1/models?supported_parameters=tools') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              { id: 'e2e/tool-model:free', name: 'Tool Model (free)', pricing: { prompt: '0', completion: '0' } },
              { id: 'e2e/paid-model', name: 'Paid Model', pricing: { prompt: '0.000002', completion: '0.000004' } },
            ],
          }),
        );
        return;
      }
      if (req.method !== 'POST' || req.url !== '/api/v1/chat/completions') {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const last = body?.messages?.at(-1);
      if (last?.role === 'tool') {
        const wearing = (JSON.parse(last.content ?? '{}') as { ok?: boolean }).ok ? 'Wearing it.' : 'That did not work.';
        res.end([': OPENROUTER PROCESSING\n\n', text(wearing), finish('stop'), 'data: [DONE]\n\n'].join(''));
        return;
      }
      res.write(': OPENROUTER PROCESSING\n\n');
      res.write(text('Okay.'));
      res.write(toolPart({ id: 'call_e2e_1', type: 'function', function: { name: 'try_item', arguments: '{"item": "Mini' } }));
      res.write(': OPENROUTER PROCESSING\n\n');
      res.write(toolPart({ function: { arguments: ' handbag"}' } }));
      res.end([finish('tool_calls'), 'data: [DONE]\n\n'].join(''));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/api/v1`, seen, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

let shell: Launched | undefined;
let profile: Profile | undefined;
let fake: Awaited<ReturnType<typeof fakeOpenRouter>> | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
  await fake?.close();
  fake = undefined;
});

const conversation = (page: Page) => page.getByRole('list', { name: 'Conversation' });
const lines = (page: Page) => conversation(page).locator('li').allTextContents();
const worn = (page: Page) => page.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? '');
/** Everything a page holds that a key could leak into: its DOM and its storage. */
const pageText = (page: Page) => page.evaluate(() => document.documentElement.outerHTML + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));

test('she chats through a free OpenRouter model, uses her tools, and the key never reaches a page, a log or the disk', async () => {
  test.setTimeout(240_000);
  fake = await fakeOpenRouter();
  profile = createProfile();
  shell = await launchShell({ profile, env: { ORCA_E2E_OPENROUTER_URL: fake.url, ORCA_E2E_KEYRING: 'ephemeral' } });
  const logs: string[] = [];
  shell.app.process().stdout?.on('data', (part: Buffer) => logs.push(part.toString()));
  shell.app.process().stderr?.on('data', (part: Buffer) => logs.push(part.toString()));

  const her = await companionPage(shell.app);
  await her.getByRole('button', { name: 'Chat with Muse' }).click();
  await expect(conversation(her)).toBeVisible();
  await expect(her.getByText(/^Sent to Anthropic’s Claude:/)).toBeVisible();

  // Claude is the default, and what OpenRouter means is said beside the switch before it is on.
  await her.getByRole('button', { name: 'Chat settings' }).click();
  const choice = her.getByRole('radio', { name: 'OpenRouter, free models' });
  await expect(choice).not.toBeChecked();
  await expect(her.getByRole('radio', { name: 'Claude (default)' })).toBeChecked();
  await expect(her.getByTestId('openrouter-privacy')).toContainText('goes to OpenRouter and to the company that runs the free model you pick');
  await expect(her.getByTestId('openrouter-privacy')).toContainText('openrouter.ai/settings/privacy');
  // A controlled radio: it shows checked once main has answered, so click, then wait for it.
  await choice.click();
  await expect(choice).toBeChecked();
  await expect(her.getByTestId('openrouter-model')).toHaveText('No model picked yet. Pick one to chat.');
  expect(fake.seen).toEqual([]);

  await her.getByLabel('OpenRouter API key').fill(FAKE_KEY);
  await her.getByRole('button', { name: 'Save OpenRouter key' }).click();
  await expect(her.getByText('An OpenRouter key is saved, encrypted by your system keyring.')).toBeVisible();

  await her.getByRole('button', { name: 'Choose a free model…' }).click();
  const picker = her.getByRole('combobox', { name: 'Free model' });
  await expect(picker.locator('option')).toHaveText(['Pick a model', 'Tool Model (free)']);
  await picker.selectOption({ label: 'Tool Model (free)' });
  await expect(her.getByTestId('openrouter-model')).toHaveText('Chosen: Tool Model (free)');
  await her.getByRole('button', { name: 'Done' }).click();
  await expect(her.getByText(/^Sent to OpenRouter and to the company that runs the free model you picked:/)).toBeVisible();

  const world = await worldPage(shell.app);
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => worn(world), { timeout: 60_000 }).not.toBe('');
  expect(await worn(world)).not.toContain('builtin/mini-handbag');

  // She is on screen and done greeting, so the message goes into a ready chat.
  await expect.poll(() => worn(her), { timeout: 60_000 }).not.toBe('');
  await expect(her.locator('main')).not.toHaveAttribute('data-state', /^(greeting|exploring|interacting|notification|celebrating)$/, { timeout: 30_000 });
  await her.getByLabel('Message Muse').fill('Try on Mini handbag');
  await her.getByLabel('Message Muse').press('Enter');
  await expect(conversation(her).getByText('Wearing it.', { exact: true })).toBeVisible();
  expect(await lines(her)).toEqual(['Try on Mini handbag', 'Okay.', 'Put on Mini handbag', 'Wearing it.']);
  await expect.poll(() => worn(world)).toContain('builtin/mini-handbag');
  await expect.poll(() => worn(her)).toContain('builtin/mini-handbag');

  // What the fake OpenRouter saw: the list asked for without the key, then two chat requests from main with it.
  const [list, ...chats] = fake.seen;
  expect(list).toMatchObject({ method: 'GET', url: '/api/v1/models?supported_parameters=tools' });
  expect(list!.headers.authorization).toBeUndefined();
  expect(chats).toHaveLength(2);
  for (const chat of chats) {
    expect(chat.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(chat.headers['x-openrouter-title']).toBe('ORCA');
    expect(chat.headers.referer).toBeUndefined();
    expect(chat.headers['http-referer']).toBeUndefined();
    expect(chat.headers.origin).toBeUndefined();
    expect(chat.body).toMatchObject({ model: 'e2e/tool-model:free' });
    expect(chat.body).not.toHaveProperty('user');
  }
  expect(chats[1]!.body!.messages!.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('"ok":true') });

  // Stored in the Anthropic shape, bound to the OpenRouter model.
  const db = new DatabaseSync(profile.database, { readOnly: true });
  try {
    expect(db.prepare('SELECT model FROM conversations').all()).toEqual([{ model: 'openrouter:e2e/tool-model:free' }]);
    expect(db.prepare('SELECT outcome, requests FROM turns').all()).toEqual([{ outcome: 'done', requests: 2 }]);
    const rows = db.prepare('SELECT key, value FROM kv').all() as { key: string; value: string }[];
    expect(rows.map((r) => r.key)).toContain('shell.assistant.openrouter.key');
    for (const row of rows) expect(row.value.includes(FAKE_KEY), row.key).toBe(false);
  } finally {
    db.close();
  }

  // No page ever held the key, and no log line carried it.
  for (const page of [her, world]) expect(await pageText(page)).not.toContain(FAKE_KEY);
  await expect.poll(() => logs.join('')).toContain('saved an OpenRouter key');
  expect(logs.join('')).not.toContain(FAKE_KEY);

  // Nor did any file: the database, its WAL, or the browser profile.
  await shell.close();
  shell = undefined;
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of files(profile.root)) expect(readFileSync(file).includes(FAKE_KEY), file).toBe(false);
});
