import { expect, test } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchShell, packagedExecutable, repoRoot, type Launched } from './launch';
import { clickTrayEntry, readTrayMenu } from './tray';

let shell: Launched | undefined;
test.afterEach(async () => {
  await shell?.close();
  shell = undefined;
});

const LIST = 'org.gnome.settings-daemon.plugins.media-keys custom-keybindings';
const ENTRY = 'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding:/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/orca/';
const OTHERS = "['/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/', '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom7/']";

async function trayEntries(l: Launched) {
  const pid = l.app.process().pid ?? Number.NaN;
  await expect.poll(async () => (await readTrayMenu(pid))?.entries.length ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);
  return (await readTrayMenu(pid))!;
}

const shortcutPage = async (l: Launched) => {
  await expect.poll(() => l.app.windows().some((w) => w.url() === 'app://orca/shortcut')).toBe(true);
  return l.app.windows().find((w) => w.url() === 'app://orca/shortcut')!;
};

test('in a source checkout the keyboard shortcut is offered as installed-app only, and its page says why', async () => {
  test.skip(packagedExecutable !== undefined, 'the packaged build offers it');
  shell = await launchShell();
  const { entries } = await trayEntries(shell);
  expect(entries.find((e) => e.label.startsWith('Set up a keyboard shortcut'))).toMatchObject({ label: 'Set up a keyboard shortcut… (installed app only)', enabled: false });
  expect(entries.some((e) => e.label === 'Remove keyboard shortcut')).toBe(false);

  const world = shell.app.windows().find((w) => w.url().startsWith('app://orca/'))!;
  await world.goto('app://orca/shortcut', { waitUntil: 'domcontentloaded' });
  await expect(world.getByRole('heading', { name: /Keyboard shortcut/ })).toBeVisible();
  await expect(world.getByText(/needs the installed app/)).toBeVisible();
  await expect(world.getByRole('button', { name: 'Create shortcut' })).toHaveCount(0);
});

/**
 * The whole flow in a packaged build (ORCA_E2E_APP). A fake gsettings first on PATH keeps
 * GNOME's settings in a temp file, and every launch also has GSETTINGS_BACKEND=memory.
 */
test('the installed app sets the shortcut up only after the confirmation, keeps the other shortcuts, and removes it from the tray', async () => {
  test.skip(packagedExecutable === undefined, 'needs a packaged build: ORCA_E2E_APP=desktop/release/linux-unpacked/orca');
  mkdirSync(test.info().outputDir, { recursive: true });
  const state = path.join(test.info().outputDir, 'gsettings.json');
  writeFileSync(state, JSON.stringify({ [LIST]: OTHERS }));
  const settings = () => JSON.parse(readFileSync(state, 'utf8')) as Record<string, string>;
  const verbs = () => readFileSync(`${state}.log`, 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as string[])[0]);
  const fakeDir = path.join(repoRoot, 'e2e-desktop', 'fake-gsettings');
  const command = `${path.resolve(repoRoot, packagedExecutable!)} --ozone-platform=x11 --toggle`;
  shell = await launchShell({ args: ['--hidden'], env: { PATH: `${fakeDir}:${process.env['PATH'] ?? ''}`, FAKE_GSETTINGS_STATE: state } });

  // At start main only reads, to know whether to offer removal.
  await expect.poll(() => existsSync(`${state}.log`)).toBe(true);
  let menu = await trayEntries(shell);
  const setUp = menu.entries.find((e) => e.label === 'Set up a keyboard shortcut…');
  expect(setUp?.enabled).toBe(true);
  expect(menu.entries.some((e) => e.label === 'Remove keyboard shortcut')).toBe(false);

  await clickTrayEntry(menu.bus, setUp!.id);
  const page = await shortcutPage(shell);
  await expect(page.getByText(command)).toBeVisible();
  await expect(page.getByText('ORCA companion')).toBeVisible();
  await expect(page.getByLabel(/^Keys/)).toHaveValue('<Super><Alt>o');
  expect(new Set(verbs())).toEqual(new Set(['get']));

  await page.getByLabel(/^Keys/).fill('<Control><Alt>k');
  await page.getByRole('button', { name: 'Create shortcut' }).click();
  await expect(page.locator('kbd')).toHaveText('<Control><Alt>k');
  expect(settings()).toEqual({
    [LIST]: `${OTHERS.slice(0, -1)}, '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/orca/']`,
    [`${ENTRY} name`]: "'ORCA companion'",
    [`${ENTRY} command`]: `'${command}'`,
    [`${ENTRY} binding`]: "'<Control><Alt>k'",
  });

  await expect.poll(async () => (await trayEntries(shell!)).entries.map((e) => e.label)).toContain('Remove keyboard shortcut');
  menu = await trayEntries(shell);
  await clickTrayEntry(menu.bus, menu.entries.find((e) => e.label === 'Remove keyboard shortcut')!.id);
  await expect.poll(settings).toEqual({ [LIST]: OTHERS });
  await expect.poll(async () => (await trayEntries(shell!)).entries.map((e) => e.label)).not.toContain('Remove keyboard shortcut');
});
