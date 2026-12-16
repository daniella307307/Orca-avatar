import { expect, test, type Page } from '@playwright/test';
import { companionPage, createProfile, launchShell, worldPage, type Launched, type Profile } from './launch';
import { createFixture, type Fixture, type FixtureOptions } from './voiceFixture';

let shell: Launched | undefined;
let profile: Profile | undefined;
let fixtures: Fixture | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
  profile?.remove();
  profile = undefined;
  fixtures?.close();
  fixtures = undefined;
});

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const voiceSwitch = (page: Page) => page.getByRole('switch', { name: /^Voice is/ });
const wakeSwitch = (page: Page) => page.getByRole('switch', { name: /Hey Orca/ });
const interruptSwitch = (page: Page) => page.getByRole('switch', { name: /interrupt her/ });

interface Seen {
  __tracks: MediaStreamTrack[];
  __uses: string[];
  __phases: string[];
}

async function start(options: FixtureOptions) {
  const fx = (fixtures = await createFixture(options));
  profile = createProfile();
  shell = await launchShell({
    profile,
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fx.microphone}%noloop`],
    env: { ORCA_E2E_VOICE: 'scripted', ORCA_E2E_VOICE_CATALOG: fx.catalogue, ORCA_E2E_ASSISTANT: 'scripted' },
  });
  const her = await companionPage(shell.app);
  const world = await worldPage(shell.app);
  await her.evaluate(() => {
    const seen = window as unknown as Seen;
    seen.__tracks = [];
    seen.__uses = [];
    seen.__phases = [];
    window.orca!.voice.onChange((s) => {
      if (seen.__uses.at(-1) !== s.microphone) seen.__uses.push(s.microphone);
      if (seen.__phases.at(-1) !== s.phase) seen.__phases.push(s.phase);
    });
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await open(constraints);
      seen.__tracks.push(...stream.getTracks());
      return stream;
    };
  });
  await shell.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'ORCA companion')?.webContents.setAudioMuted(true));
  await world.goto('app://orca/voice', { waitUntil: 'domcontentloaded' });
  return { fx, her, world, app: shell.app };
}

const downloadSpeech = async (world: Page, fx: Fixture) => {
  const total = fx.sizes.reduce((a, b) => a + b, 0);
  await world.getByRole('button', { name: `Download (${mb(total)})` }).click();
  await expect(world.getByText('All three are on this computer.')).toBeVisible({ timeout: 60_000 });
};
const turnVoiceOn = async (world: Page) => {
  await voiceSwitch(world).click();
  await expect(world.getByText('Ready. Press her microphone button to talk.')).toBeVisible({ timeout: 30_000 });
};
const tracks = (her: Page) => her.evaluate(() => (window as unknown as Seen).__tracks.map((t) => t.readyState));
const uses = (her: Page) => her.evaluate(() => (window as unknown as Seen).__uses.join(' > '));
interface WokenLayout {
  bannerBottom: number;
  bubbleTop: number;
}
/** Read in one frame, the moment her banner says the wake word started the listen. */
async function wokenLayout(her: Page): Promise<WokenLayout> {
  const read = () =>
    her.evaluate(() => {
      const banner = document.querySelector('[data-testid="microphone-open"]');
      const bubble = document.querySelector('[aria-live="polite"] p');
      if (banner?.getAttribute('data-use') !== 'woken' || !bubble) return null;
      return { bannerBottom: banner.getBoundingClientRect().bottom, bubbleTop: bubble.getBoundingClientRect().top };
    });
  const seen: { layout: WokenLayout | null } = { layout: null };
  await expect.poll(async () => (seen.layout = await read()), { timeout: 60_000, intervals: [50] }).not.toBeNull();
  return seen.layout!;
}
const status = (her: Page) => her.evaluate(() => window.orca!.voice.status().then((s) => ({ microphone: s.microphone, phase: s.phase, interrupt: s.interrupt, wake: s.wake.on })));

test('the wake word and interrupting are off by default, and while she is ready the microphone is closed', async () => {
  test.setTimeout(240_000);
  const { fx, her, world } = await start({ wake: true });
  await downloadSpeech(world, fx);
  await turnVoiceOn(world);
  await expect(wakeSwitch(world)).not.toBeChecked();
  await expect(interruptSwitch(world)).not.toBeChecked();
  await expect(world.getByTestId('microphone-open')).toHaveCount(0);
  await expect(her.getByTestId('microphone-open')).toHaveCount(0);
  await world.waitForTimeout(1500);
  expect(await status(her)).toEqual({ microphone: 'none', phase: 'ready', interrupt: false, wake: false });
  expect(await tracks(her)).toEqual([]);
  expect(fx.requests.filter((r) => r.includes('kws'))).toEqual([]);
});

test('the wake word needs its own approved model, then opens the microphone with an indicator, hears the phrase, and pause closes it', async () => {
  test.setTimeout(240_000);
  const { fx, her, world } = await start({ wake: true, tone: { from: 4.0, to: 5.5 }, seconds: 8 });
  await downloadSpeech(world, fx);
  await turnVoiceOn(world);

  const row = world.getByRole('list', { name: 'Wake word model' }).getByRole('listitem');
  await expect(row).toContainText(mb(fx.wakeBytes!));
  await expect(row).toContainText('127.0.0.1');
  expect(fx.requests.filter((r) => r.includes('kws'))).toEqual([]);

  await wakeSwitch(world).click();
  await expect(wakeSwitch(world)).toBeChecked();
  await expect(world.getByText('The wake word waits until the keyword model is downloaded. The microphone is closed.')).toBeVisible();
  expect(await status(her)).toMatchObject({ microphone: 'none' });
  expect(await tracks(her)).toEqual([]);

  await world.getByRole('button', { name: `Download the keyword model (${mb(fx.wakeBytes!)})` }).click();
  await expect(world.getByText('The keyword model is on this computer.')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => uses(her), { timeout: 30_000 }).toMatch(/wake-word/);
  const banner = world.getByTestId('microphone-open');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('data-use', 'wake-word');
  await expect(her.getByTestId('microphone-open')).toHaveAttribute('data-use', 'wake-word');
  if (process.env['ORCA_SHOTS']) await her.screenshot({ path: '.shots/phase5c-companion-banner.png' });

  const woken = await wokenLayout(her);
  expect(woken.bubbleTop).toBeGreaterThanOrEqual(woken.bannerBottom);
  if (process.env['ORCA_SHOTS']) await her.screenshot({ path: '.shots/phase5c-companion-woken.png', animations: 'disabled' });
  expect((await uses(her)).startsWith('none > wake-word')).toBe(true);

  if (process.env['ORCA_SHOTS']) {
    await world.screenshot({ path: '.shots/phase5c-voice-page.png', fullPage: true });
  }
  await world.getByRole('button', { name: 'Pause wake word until I resume' }).click();
  await expect(world.getByTestId('microphone-open')).toHaveCount(0);
  await expect.poll(async () => (await tracks(her)).every((s) => s === 'ended')).toBe(true);
  await world.getByRole('button', { name: 'Resume wake word' }).click();
  await expect(wakeSwitch(world)).toBeChecked();
});

test('interrupting is off by default, and with it on, speaking over her stops her and she listens', async () => {
  test.setTimeout(240_000);
  const { fx, her, world } = await start({ wake: false, tone: [{ from: 1.0, to: 2.6 }, { from: 3.5, to: 6.5 }], seconds: 9 });
  await downloadSpeech(world, fx);
  await turnVoiceOn(world);
  await world.evaluate(() => window.orca!.voice.setRate(0.6));
  await expect(interruptSwitch(world)).not.toBeChecked();
  await interruptSwitch(world).click();
  await expect(interruptSwitch(world)).toBeChecked();

  await her.evaluate(async () => {
    await window.orca!.voice.listen();
  });
  await expect.poll(() => her.evaluate(() => (window as unknown as Seen).__phases.join(' > ')), { timeout: 60_000 }).toMatch(/speaking > listening/);
  expect(await uses(her)).toMatch(/utterance > .*interrupt/);
});

test('the device picker lists the fake microphone and the level meter moves during a test', async () => {
  test.setTimeout(240_000);
  const { fx, her, world } = await start({ wake: false, tone: { from: 0.3, to: 3.5 } });
  await downloadSpeech(world, fx);
  await turnVoiceOn(world);
  const picker = world.getByRole('combobox', { name: 'Input device' });
  await expect(picker.getByRole('option')).toHaveCount(1);
  await world.getByRole('button', { name: 'Test microphone' }).click();
  await expect(world.getByTestId('microphone-open')).toHaveAttribute('data-use', 'test');
  const meter = world.getByRole('meter', { name: 'Microphone level' });
  await expect.poll(() => meter.evaluate((el: HTMLMeterElement) => el.value), { timeout: 10_000 }).toBeGreaterThan(0.05);
  await expect.poll(async () => await picker.getByRole('option').count(), { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(picker.getByRole('option', { name: /Fake Audio Input/ }).first()).toBeAttached();
  await expect(world.getByTestId('microphone-open')).toHaveCount(0, { timeout: 15_000 });
  expect(await status(her)).toMatchObject({ microphone: 'none' });
});
