import { expect, test, type Page } from '@playwright/test';

const dock = (page: Page) => page.getByLabel('Muse, your digital twin');

test('the companion follows you, steps aside for dialogs and opens her world', async ({ page }) => {
  await page.goto('/dreams');
  await expect(dock(page)).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(1);

  await page.getByRole('button', { name: 'Make a wish' }).click();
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
  await page.goto('/dreams');
  await page.getByRole('button', { name: 'Make a wish' }).click();
  await page.getByLabel('What do you dream of?').fill('Water the plants');
  await page.getByRole('button', { name: 'Add dream' }).click();
  await page.getByRole('checkbox').check();

  await page.getByRole('link', { name: /muse’s world/i }).click();
  await page.getByRole('tab', { name: 'Activity' }).click();
  const timeline = page.getByRole('tabpanel');
  await expect(timeline).toContainText('Made a dream come true');
  await expect(timeline).toContainText('Visited Dreams');
  await expect(timeline).not.toContainText('Water the plants');
});

test('your name is remembered and greets you', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('What should I call you?').fill('Ada');
  await page.getByRole('button', { name: 'Say hi' }).click();
  await expect(page.getByRole('heading', { name: /Hi, Ada/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Hi, Ada/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('Ada’s ORCA');
});

test('naming your twin renames her everywhere', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Your twin’s name').fill('Luna');
  await expect(page.getByLabel('Luna, your digital twin')).toBeVisible();
  await expect(page.getByRole('link', { name: /Luna’s world/ })).toBeVisible();
});

test('diary words never reach the activity timeline', async ({ page }) => {
  await page.goto('/diary');
  await page.getByLabel('Dear diary…').fill('Top secret crush on the barista');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByText('Top secret crush on the barista')).toBeVisible();
  await page.getByRole('button', { name: 'Read' }).click();
  await page.goto('/muse');
  await page.getByRole('tab', { name: 'Activity' }).click();
  const timeline = page.getByRole('tabpanel');
  await expect(timeline).toContainText('Wrote something');
  await expect(timeline).not.toContainText('secret');
  await expect(timeline).not.toContainText('barista');
});

test('wardrobe choices persist across reloads', async ({ page }) => {
  await page.goto('/muse');
  await page.getByRole('group', { name: 'Outfit colour' }).getByRole('button', { name: 'Plum' }).click();
  await page.getByRole('group', { name: 'Skin tone' }).getByRole('button', { name: 'Cocoa' }).click();
  await page.reload();
  await expect(page.getByRole('group', { name: 'Outfit colour' }).getByRole('button', { name: 'Plum' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Skin tone' }).getByRole('button', { name: 'Cocoa' })).toHaveAttribute('aria-pressed', 'true');
});

test('locked items stay locked until their milestone', async ({ page }) => {
  await page.goto('/muse');
  await expect(page.getByRole('group', { name: 'Jewelry' }).getByRole('button', { name: /Gold hoops/ })).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Environment' }).getByRole('button', { name: 'Pastel twilight terrace' })).toBeEnabled();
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
  for (const path of ['/', '/diary', '/dreams', '/inbox', '/muse']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('camera view buttons change the view', async ({ page }) => {
  await page.goto('/muse');
  const views = page.getByRole('group', { name: 'Camera angle' });
  await expect(views.getByRole('button', { name: 'Front' })).toHaveAttribute('aria-pressed', 'true');
  const stage = page.locator('[data-muse-stage]');
  await page.waitForTimeout(1500);
  const front = await stage.screenshot();

  await views.getByRole('button', { name: 'Side' }).click();
  await expect(views.getByRole('button', { name: 'Side' })).toHaveAttribute('aria-pressed', 'true');
  await expect(views.getByRole('button', { name: 'Front' })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => !(await stage.screenshot()).equals(front), { timeout: 30_000 }).toBe(true);

  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Rotate left' }).click();
  await views.getByRole('button', { name: 'Face' }).click();
  await expect(views.getByRole('button', { name: 'Face' })).toHaveAttribute('aria-pressed', 'true');
});

test('the runway button runs a whole show and then is ready again', async ({ page }) => {
  await page.goto('/muse');
  const stage = page.getByRole('region', { name: /world/i });
  // Its label changes while the show runs, so find it by its group.
  const runway = page.getByRole('group', { name: 'Runway' }).getByRole('button');
  await expect(stage).toHaveAttribute('data-show', 'idle');
  await runway.click();
  await expect(runway).toBeDisabled();
  await expect(stage).not.toHaveAttribute('data-show', 'idle');
  await expect(stage).toHaveAttribute('data-show', 'done', { timeout: 60_000 });
  await expect(runway).toBeEnabled();
});

test('the camera follows her down the runway', async ({ page }) => {
  await page.goto('/muse');
  const follow = page.getByRole('button', { name: 'Follow runway' });
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Runway', exact: true }).click();
  await expect(page.getByRole('region', { name: /world/i })).toHaveAttribute('data-show', 'done', { timeout: 60_000 });
});

test('the environment switch swaps rooms; the runway belongs to the atelier', async ({ page }) => {
  await page.goto('/muse');
  const rooms = page.getByRole('group', { name: 'Environment' });
  await expect(rooms.getByRole('button', { name: 'Pastel atelier' })).toHaveAttribute('aria-pressed', 'true');
  await rooms.getByRole('button', { name: 'Lilac studio' }).click();
  await expect(rooms.getByRole('button', { name: 'Lilac studio' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Runway', exact: true })).toHaveCount(0);
  await rooms.getByRole('button', { name: 'Pastel atelier' }).click();
  await expect(page.getByRole('button', { name: 'Runway', exact: true })).toBeVisible();
});

test('on desktop the stage controls are painted above the WebGL canvas', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/muse');
  await page.getByRole('group', { name: 'Camera angle' }).waitFor();
  // The canvas ignores pointer events, so clicks reach hidden buttons too. Make it hittable to test paint order.
  await page.locator('canvas').evaluate((c) => ((c as HTMLElement).style.pointerEvents = 'auto'));
  const targets = [
    page.getByRole('group', { name: 'Camera angle' }).getByRole('button', { name: 'Front' }),
    page.getByRole('group', { name: 'Runway' }).getByRole('button'),
    page.getByRole('button', { name: 'Zoom in' }),
    page.getByRole('status'),
  ];
  for (const t of targets) {
    await expect(t).toBeVisible();
    const hit = await t.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && el.contains(top);
    });
    expect(hit, 'control is covered by the canvas').toBe(true);
  }
});
