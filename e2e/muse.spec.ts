import { expect, test, type Page } from '@playwright/test';

const dock = (page: Page) => page.getByLabel('Muse, your digital twin');

test('the companion follows you, steps aside for dialogs and opens her world', async ({ page }) => {
  await page.goto('/tasks');
  await expect(dock(page)).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(1);

  await page.getByRole('button', { name: 'New task' }).click();
  await expect(dock(page)).toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(dock(page)).not.toHaveAttribute('inert', '');

  await page.getByRole('button', { name: /open muse/i }).click();
  await page.getByRole('link', { name: /enter her world/i }).click();
  await expect(page).toHaveURL(/\/muse$/);
  await expect(dock(page)).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(1);
});

test('real activity drives her state', async ({ page }) => {
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Title').fill('Water the plants');
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByRole('checkbox').check();

  await page.getByRole('link', { name: /muse/i }).last().click();
  await page.getByRole('tab', { name: 'Activity' }).click();
  const timeline = page.getByRole('tabpanel');
  await expect(timeline).toContainText('Completed a task');
  await expect(timeline).toContainText('Visited Tasks');
  await expect(timeline).not.toContainText('Water the plants');
});

test('wardrobe choices persist across reloads', async ({ page }) => {
  await page.goto('/muse');
  await page.getByRole('group', { name: 'Outfit' }).getByRole('button', { name: 'Wide-leg jumpsuit' }).click();
  await page.getByRole('group', { name: 'Hair' }).getByRole('button', { name: 'High ponytail' }).click();
  await page.reload();
  await expect(page.getByRole('group', { name: 'Outfit' }).getByRole('button', { name: 'Wide-leg jumpsuit' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Hair' }).getByRole('button', { name: 'High ponytail' })).toHaveAttribute('aria-pressed', 'true');
});

test('locked items stay locked until their milestone', async ({ page }) => {
  await page.goto('/muse');
  await expect(page.getByRole('group', { name: 'Outfit' }).getByRole('button', { name: /Scorpio gown/ })).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Environment' }).getByRole('button', { name: 'Celestial terrace' })).toBeEnabled();
});

test('the world still works without WebGL', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/.test(type) ? null : (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  const page = await context.newPage();
  await page.goto('/muse');
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.getByRole('img').first()).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Wardrobe' })).toBeVisible();
  await context.close();
});

test('layout fits small screens without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ['/', '/tasks', '/muse']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
