import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { companionPage, createProfile, launchShell, worldPage, type Launched, type Profile } from './launch';

let shell: Launched | undefined;
let profile: Profile | undefined;
let server: Server | undefined;
let work: string | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
  server?.closeAllConnections();
  server?.close();
  server = undefined;
  if (work) rmSync(work, { recursive: true, force: true });
  work = undefined;
});

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

function archive(dir: string, name: string, files: Readonly<Record<string, Buffer | string>>): Buffer {
  const release = path.join(dir, `${name}-src`, 'release-1.0');
  mkdirSync(release, { recursive: true });
  for (const [file, data] of Object.entries(files)) writeFileSync(path.join(release, file), data);
  const out = path.join(dir, `${name}.tar.bz2`);
  execFileSync('tar', ['-cjf', out, '-C', path.join(dir, `${name}-src`), 'release-1.0']);
  return readFileSync(out);
}

/**
 * What Chromium's fake microphone plays: a second of silence, a tone burst that wavers like a voice (a steady
 * tone is what a noise suppressor removes), then silence long enough for the pause that ends speech. 16-bit
 * mono at 16 kHz, played once.
 */
const RECORDING_SECONDS = 4.5;

function microphoneWav(file: string): void {
  const rate = 16_000;
  const samples = new Int16Array(Math.round(rate * RECORDING_SECONDS));
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    if (t < 1.0 || t > 2.6) continue;
    const pitch = 220 + 80 * Math.sin(2 * Math.PI * 3 * t);
    const wobble = 0.65 + 0.35 * Math.sin(2 * Math.PI * 4 * t);
    samples[i] = Math.round(12_000 * wobble * (Math.sin(2 * Math.PI * pitch * t) + 0.5 * Math.sin(2 * Math.PI * 2 * pitch * t)));
  }
  const data = Buffer.from(samples.buffer);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([header, data]));
}

interface Fixture {
  readonly catalogue: string;
  readonly microphone: string;
  readonly sizes: readonly [number, number, number];
  corrupt: boolean;
}

async function fixture(): Promise<Fixture> {
  work = mkdtempSync(path.join(os.tmpdir(), 'orca-voice-e2e-'));
  const vad = randomBytes(1_200_000);
  const stt = archive(work, 'stt', { 'encoder_model.ort': randomBytes(2_000_000), 'decoder_model_merged.ort': 'dec', 'tokens.txt': 'tok' });
  const tts = archive(work, 'tts', { 'model.int8.onnx': randomBytes(1_500_000), 'voices.bin': 'v', 'tokens.txt': 't', 'lexicon-us-en.txt': 'l' });
  const state: Fixture = { catalogue: path.join(work, 'catalogue.json'), microphone: path.join(work, 'microphone.wav'), sizes: [vad.length, stt.length, tts.length], corrupt: false };

  const bodies: Record<string, Buffer> = { '/vad.onnx': vad, '/stt.tar.bz2': stt, '/tts.tar.bz2': tts };
  server = createServer((req, res) => {
    const real = bodies[req.url ?? ''];
    if (!real) return void res.writeHead(404).end();
    const body = state.corrupt && req.url === '/vad.onnx' ? randomBytes(real.length) : real;
    res.writeHead(200, { 'content-length': String(body.length) });
    let at = 0;
    const send = () => {
      if (res.destroyed || at >= body.length) return void res.end();
      res.write(body.subarray(at, at + 65_536));
      at += 65_536;
      setTimeout(send, 20);
    };
    send();
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const entry = (id: string, family: string, name: string, purpose: string, file: string, body: Buffer, archive: 'file' | 'tar.bz2', files: object, licence: string) => ({
    id, family, name, purpose, url: `${base}/${file}`, bytes: body.length, sha256: sha(body), licence, archive, files,
  });
  writeFileSync(
    state.catalogue,
    JSON.stringify({
      models: [
        entry('test-vad', 'silero', 'Test VAD', 'Hears you start and stop', 'vad.onnx', vad, 'file', { model: 'vad.onnx' }, 'MIT'),
        entry('test-stt', 'moonshine', 'Test STT', 'Turns speech into text', 'stt.tar.bz2', stt, 'tar.bz2', { encoder: 'encoder_model.ort', mergedDecoder: 'decoder_model_merged.ort', tokens: 'tokens.txt' }, 'MIT'),
        entry('test-tts', 'kokoro', 'Test TTS', 'Her voice', 'tts.tar.bz2', tts, 'tar.bz2', { model: 'model.int8.onnx', voices: 'voices.bin', tokens: 'tokens.txt', lexicon: 'lexicon-us-en.txt' }, 'Apache-2.0'),
      ],
      selection: { vad: 'test-vad', stt: 'test-stt', tts: 'test-tts' },
    }),
  );
  microphoneWav(state.microphone);
  return state;
}

interface Seen {
  __phases: string[];
  __chunks: { u: number; n: number; last: boolean }[];
  __tracks: MediaStreamTrack[];
}

const storeDir = (p: Profile) => path.join(p.dataHome, 'orca', 'voice');
const listing = (dir: string) => (existsSync(dir) ? readdirSync(dir).sort() : []);

function messages(file: string): { role: string; content: string }[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare('SELECT role, content FROM messages ORDER BY id').all() as { role: string; content: string }[];
  } finally {
    db.close();
  }
}

function herShown(file: string): string | null {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return (db.prepare(`SELECT value FROM kv WHERE key = 'orca.companion.shown'`).get() as { value: string } | undefined)?.value ?? null;
  } finally {
    db.close();
  }
}

const microphone = (page: Page) => page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => (s.getTracks().forEach((t) => t.stop()), 'granted'), (e: Error) => e.name));

const recordPhases = (page: Page) =>
  page.evaluate(() => {
    const seen = window as unknown as Seen;
    seen.__phases = [];
    window.orca!.voice.onChange((s) => void (seen.__phases.at(-1) !== s.phase && seen.__phases.push(s.phase)));
  });
const phasesOn = (page: Page) => page.evaluate(() => (window as unknown as Seen).__phases.join(' > '));

async function voiceOn({ claudeAccess = true } = {}) {
  const fx = await fixture();
  profile = createProfile();
  shell = await launchShell({
    profile,
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fx.microphone}%noloop`],
    env: { ORCA_E2E_VOICE: 'scripted', ORCA_E2E_VOICE_CATALOG: fx.catalogue, ...(claudeAccess ? { ORCA_E2E_ASSISTANT: 'scripted' } : {}) },
  });
  const app = shell.app;
  const her = await companionPage(app);
  const world = await worldPage(app);
  await world.goto('app://orca/voice', { waitUntil: 'domcontentloaded' });
  await world.getByRole('button', { name: /^Download/ }).click();
  await expect(world.getByText('All three are on this computer.')).toBeVisible({ timeout: 60_000 });
  await world.getByRole('switch').click();
  await expect(world.getByText('Ready. Press her microphone button to talk.')).toBeVisible({ timeout: 30_000 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')?.webContents.setAudioMuted(true));
  return { app, her, world, database: profile.database };
}

const reloadHerOnHerFirstSound = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, ipcMain }) => {
    const g = globalThis as unknown as { __played: number[] };
    g.__played = [];
    ipcMain.on('orca:voice-played', (_event, utterance: number) => void g.__played.push(utterance));
    const contents = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')!.webContents;
    const send = contents.send.bind(contents);
    let reloaded = false;
    contents.send = (channel: string, ...args: unknown[]) => {
      send(channel, ...args);
      if (channel !== 'orca:voice-speech' || reloaded) return;
      reloaded = true;
      setTimeout(() => contents.reload(), 0);
    };
  });

const voiceProcesses = (app: ElectronApplication) => app.evaluate(({ app: a }) => a.getAppMetrics().filter((m) => m.name === 'orca-voice').map((m) => m.pid));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('she listens when asked, hears the fake microphone, sends the words to chat as a spoken turn and speaks the reply, all through her own process', async () => {
  test.setTimeout(300_000);
  const fx = await fixture();
  profile = createProfile();
  shell = await launchShell({
    profile,
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fx.microphone}%noloop`],
    env: { ORCA_E2E_VOICE: 'scripted', ORCA_E2E_VOICE_CATALOG: fx.catalogue, ORCA_E2E_ASSISTANT: 'scripted' },
  });
  const app = shell.app;
  const logs: string[] = [];
  app.process().stdout?.on('data', (d: Buffer) => logs.push(String(d)));
  app.process().stderr?.on('data', (d: Buffer) => logs.push(String(d)));
  const her = await companionPage(app);
  const world = await worldPage(app);

  expect(await microphone(her)).toBe('NotAllowedError');
  expect(await microphone(world)).toBe('NotAllowedError');
  expect(await voiceProcesses(app)).toEqual([]);
  expect(await her.evaluate(() => window.orca?.voice.status().then((s) => [s.enabled, s.phase]))).toEqual([false, 'off']);
  await expect(her.getByRole('button', { name: /Talk to Muse|Set up voice/ })).toHaveCount(0);

  await world.goto('app://orca/voice', { waitUntil: 'domcontentloaded' });
  const rows = world.getByRole('list', { name: 'Speech models' }).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  const [vadBytes, sttBytes, ttsBytes] = fx.sizes;
  await expect(rows.nth(0)).toContainText('Test VAD');
  await expect(rows.nth(0)).toContainText(mb(vadBytes));
  await expect(rows.nth(1)).toContainText(mb(sttBytes));
  await expect(rows.nth(2)).toContainText(mb(ttsBytes));
  await expect(rows.nth(2)).toContainText('Apache-2.0');
  await expect(rows.nth(0)).toContainText('127.0.0.1');
  const total = vadBytes + sttBytes + ttsBytes;
  await expect(world.getByText(`Together they are ${mb(total)}`)).toBeVisible();
  const download = world.getByRole('button', { name: `Download (${mb(total)})` });
  await expect(download).toBeVisible();
  expect(listing(storeDir(profile))).toEqual([]);

  fx.corrupt = true;
  await download.click();
  await expect(world.getByText('The file did not match its checksum, so ORCA deleted it.')).toBeVisible();
  await expect(world.getByText('A download did not finish. Nothing partial was kept.')).toBeVisible();
  expect(listing(storeDir(profile))).toEqual([]);

  fx.corrupt = false;
  await world.getByRole('button', { name: `Download (${mb(total)})` }).click();
  const progress = world.getByRole('progressbar');
  await expect(progress.first()).toBeVisible();
  await expect.poll(() => progress.first().evaluate((el: HTMLProgressElement) => el.value)).toBeGreaterThan(0);
  await expect(world.getByText('All three are on this computer.')).toBeVisible({ timeout: 60_000 });
  expect(listing(storeDir(profile))).toEqual(['test-stt', 'test-tts', 'test-vad']);
  expect(listing(path.join(storeDir(profile), 'test-tts'))).toEqual(['lexicon-us-en.txt', 'model.int8.onnx', 'tokens.txt', 'voices.bin']);

  await world.getByRole('switch').click();
  await expect(world.getByRole('switch')).toBeChecked();
  await expect(world.getByText('Ready. Press her microphone button to talk.')).toBeVisible({ timeout: 30_000 });
  const pids = await voiceProcesses(app);
  expect(pids).toHaveLength(1);
  expect(alive(pids[0]!)).toBe(true);
  await expect.poll(() => logs.join('')).toMatch(/\[voice\] sherpa-onnx 2\.\d+\.\d+; engine scripted/);
  expect(await microphone(world)).toBe('NotAllowedError');

  await her.evaluate(() => {
    const seen = window as unknown as Seen;
    seen.__phases = [];
    seen.__chunks = [];
    seen.__tracks = [];
    void window.orca!.voice.status().then((s) => seen.__phases.push(s.phase));
    window.orca!.voice.onChange((s) => void (seen.__phases.at(-1) !== s.phase && seen.__phases.push(s.phase)));
    window.orca!.voice.onSpeech((s) => void seen.__chunks.push({ u: s.utterance, n: s.samples.length, last: s.last }));
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      seen.__tracks.push(...stream.getTracks());
      return stream;
    };
  });
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const g = globalThis as unknown as { __played: number[] };
    g.__played = [];
    ipcMain.on('orca:voice-played', (_event, utterance: number) => void g.__played.push(utterance));
    BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')?.webContents.setAudioMuted(true);
  });

  const mic = her.getByRole('button', { name: 'Talk to Muse' });
  await expect(mic).toBeVisible({ timeout: 30_000 });
  await mic.focus();
  await her.keyboard.press('Enter');
  await expect(her.getByText('Listening…')).toBeVisible();
  await expect(her.getByRole('button', { name: 'Done talking, send it to Muse' })).toBeVisible();

  await expect.poll(() => her.evaluate(() => (window as unknown as Seen).__phases.join(' > ')), { timeout: 60_000 }).toMatch(/listening > hearing > transcribing > speaking > ready$/);
  const phases = await her.evaluate(() => (window as unknown as Seen).__phases);
  expect(phases).toEqual(['ready', 'listening', 'hearing', 'transcribing', 'speaking', 'ready']);

  const stored = messages(profile.database);
  expect(stored.filter((m) => m.role === 'user').map((m) => JSON.parse(m.content))).toEqual([[{ type: 'text', text: 'What should I wear today?' }]]);
  expect(stored.find((m) => m.role === 'system')!.content).toContain('read aloud');
  expect(stored.filter((m) => m.role === 'assistant').map((m) => JSON.stringify(JSON.parse(m.content)))).toEqual([expect.stringContaining('You said: What should I wear today?')]);

  const chunks = await her.evaluate(() => (window as unknown as Seen).__chunks);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.at(-1)).toMatchObject({ last: true });
  const utterances = [...new Set(chunks.map((c) => c.u))];
  expect(chunks.filter((c) => c.last).map((c) => c.u)).toEqual(utterances);
  expect(chunks.reduce((sum, c) => sum + c.n, 0)).toBeGreaterThan(24_000 * 0.5);
  expect(await app.evaluate(() => (globalThis as unknown as { __played: number[] }).__played)).toEqual(utterances);

  const tracks = await her.evaluate(() => (window as unknown as Seen).__tracks.map((t) => t.readyState));
  expect(tracks).toEqual(['ended']);

  await her.getByRole('button', { name: 'Chat with Muse' }).click();
  const conversation = her.getByRole('list', { name: 'Conversation' });
  await expect(conversation.getByText('What should I wear today?', { exact: true })).toBeVisible();
  await expect(conversation.getByText('You said: What should I wear today?', { exact: true })).toBeVisible();
  await expect(her.getByRole('button', { name: 'Talk to Muse' })).toBeVisible();

  await her.evaluate(async () => {
    await window.orca!.voice.listen();
    await window.orca!.voice.finish();
  });
  await expect(her.getByText('I didn’t catch that.')).toBeVisible();
  await expect(her.getByText('I didn’t catch that.')).toBeHidden({ timeout: 15_000 });
  await expect.poll(() => her.evaluate(() => (window as unknown as Seen).__tracks.map((t) => t.readyState))).toEqual(['ended', 'ended']);
  expect(messages(profile.database).filter((m) => m.role === 'user')).toHaveLength(1);

  await world.getByRole('switch').click();
  await expect(world.getByRole('switch')).not.toBeChecked();
  await expect(world.getByText('Voice is off.')).toBeVisible();
  await expect.poll(async () => (await voiceProcesses(app)).length).toBe(0);
  await expect.poll(() => alive(pids[0]!)).toBe(false);
  expect(await microphone(her)).toBe('NotAllowedError');
  await expect(her.getByRole('button', { name: /Talk to Muse/ })).toHaveCount(0);
});

test('voice left on comes back on after a restart, with its models found where they were left, and quitting ends its process', async () => {
  test.setTimeout(240_000);
  const fx = await fixture();
  profile = createProfile();
  const env = { ORCA_E2E_VOICE: 'scripted', ORCA_E2E_VOICE_CATALOG: fx.catalogue, ORCA_E2E_ASSISTANT: 'scripted' };
  shell = await launchShell({ profile, env });
  let world = await worldPage(shell.app);
  await world.goto('app://orca/voice', { waitUntil: 'domcontentloaded' });
  await world.getByRole('button', { name: /^Download/ }).click();
  await expect(world.getByText('All three are on this computer.')).toBeVisible({ timeout: 60_000 });
  await world.getByRole('switch').click();
  await expect(world.getByText('Ready. Press her microphone button to talk.')).toBeVisible({ timeout: 30_000 });
  const [before] = await voiceProcesses(shell.app);
  await shell.close();
  await expect.poll(() => alive(before!)).toBe(false);

  shell = await launchShell({ profile, env });
  world = await worldPage(shell.app);
  await world.goto('app://orca/voice', { waitUntil: 'domcontentloaded' });
  await expect(world.getByText('All three are on this computer.')).toBeVisible();
  await expect(world.getByText('Ready. Press her microphone button to talk.')).toBeVisible({ timeout: 30_000 });
  expect(await voiceProcesses(shell.app)).toHaveLength(1);
});

test('reloading her page while she speaks silences her and voice is ready again, while the reply finishes as text', async () => {
  test.setTimeout(240_000);
  const { app, her, world, database } = await voiceOn();
  await recordPhases(world);
  await reloadHerOnHerFirstSound(app);

  await her.getByRole('button', { name: 'Talk to Muse' }).click();
  await expect.poll(() => phasesOn(world), { timeout: 60_000 }).toBe('listening > hearing > transcribing > speaking > ready');
  await expect.poll(() => messages(database).filter((m) => m.role === 'assistant').length, { timeout: 30_000 }).toBe(1);
  await expect(her.getByRole('button', { name: 'Talk to Muse' })).toBeVisible({ timeout: 30_000 });
  expect(await phasesOn(world)).toBe('listening > hearing > transcribing > speaking > ready');
  expect(await app.evaluate(() => (globalThis as unknown as { __played: number[] }).__played)).toEqual([]);
});

test('Cancel while she listens sends nothing to the chat', async () => {
  test.setTimeout(240_000);
  const { her, world, database } = await voiceOn();
  await recordPhases(world);

  await her.getByRole('button', { name: 'Talk to Muse' }).click();
  await expect(her.getByText('Listening…')).toBeVisible();
  await her.getByRole('button', { name: 'Cancel, send nothing' }).click();
  await expect(her.getByRole('button', { name: 'Talk to Muse' })).toBeVisible();
  await her.waitForTimeout(RECORDING_SECONDS * 1_000);
  expect(await phasesOn(world)).toMatch(/^listening( > hearing)? > ready$/);
  expect(messages(database).filter((m) => m.role === 'user')).toEqual([]);
  await her.getByRole('button', { name: 'Chat with Muse' }).click();
  await expect(her.getByRole('list', { name: 'Conversation' }).getByText('Say hi to Muse.')).toBeVisible();
});

/** Every distinct value of `data-state` on the matching element, in order, noted from the moment this runs. */
const recordStates = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const seen: string[] = [];
    const note = () => {
      const now = document.querySelector(sel)?.getAttribute('data-state');
      if (now && seen.at(-1) !== now) seen.push(now);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
    note();
    (window as unknown as { __states: string[] }).__states = seen;
  }, selector);
const statesOf = (page: Page) => page.evaluate(() => (window as unknown as { __states: string[] }).__states);

test('she listens, thinks and talks in the companion and in the world together, and both settle after', async () => {
  test.setTimeout(300_000);
  const { app, her, world, database } = await voiceOn();
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  await world.getByRole('tab', { name: 'Chat' }).click();
  // Her startup hello is a performance that outranks listening, so let it end first, in both windows.
  await expect.poll(() => her.evaluate(() => document.documentElement.dataset['wardrobeItems'] ?? ''), { timeout: 60_000 }).not.toBe('');
  await expect(her.locator('main')).toHaveAttribute('data-state', 'idle', { timeout: 30_000 });
  await expect(world.locator('[role=status][data-state]')).toHaveAttribute('data-state', 'idle', { timeout: 30_000 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')!.close());
  await expect.poll(() => herShown(database)).toBe('false');

  await recordStates(her, 'main[data-state]');
  await recordStates(world, '[role=status][data-state]');
  await recordPhases(world);

  await world.getByRole('button', { name: 'Talk to Muse' }).click();
  await expect.poll(() => herShown(database)).toBe('true');
  await expect(her.locator('main')).toHaveAttribute('data-state', 'listening', { timeout: 10_000 });
  await expect(world.locator('[role=status][data-state]')).toHaveAttribute('data-state', 'listening');

  await expect.poll(() => phasesOn(world), { timeout: 60_000 }).toBe('listening > hearing > transcribing > speaking > ready');
  await expect(her.locator('main')).toHaveAttribute('data-state', 'idle', { timeout: 15_000 });
  await expect(world.locator('[role=status][data-state]')).toHaveAttribute('data-state', 'idle', { timeout: 15_000 });

  for (const [name, page] of [['companion', her], ['world', world]] as const) {
    const seen = await statesOf(page);
    const first = (state: string) => seen.indexOf(state);
    expect(seen, name).toEqual(expect.arrayContaining(['listening', 'thinking', 'talking']));
    expect(first('listening'), name).toBeLessThan(first('thinking'));
    expect(first('thinking'), name).toBeLessThan(first('talking'));
    expect(seen.at(-1), name).toBe('idle');
  }
  // The same conversation is in the world's chat and the companion's.
  await expect(world.getByRole('list', { name: 'Conversation' }).getByText('You said: What should I wear today?', { exact: true })).toBeVisible();
});

test('without Claude access, words said into the world’s microphone come back to the world’s message box', async () => {
  test.setTimeout(240_000);
  const { world } = await voiceOn({ claudeAccess: false });
  await world.goto('app://orca/muse', { waitUntil: 'domcontentloaded' });
  await world.getByRole('tab', { name: 'Chat' }).click();
  await recordPhases(world);

  await world.getByRole('button', { name: 'Talk to Muse' }).click();
  await expect.poll(() => phasesOn(world), { timeout: 60_000 }).toBe('listening > hearing > transcribing > speaking > ready');
  await expect(world.getByText('I’d love to chat, but I can’t reach Claude yet.')).toBeVisible();
  await expect(world.getByLabel('Message Muse')).toHaveValue('What should I wear today?');
});
