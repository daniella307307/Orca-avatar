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

const pieces = (page: Page) => page.getByRole('list', { name: 'Pieces', exact: true });
const piece = (page: Page, name: string) => pieces(page).getByRole('button', { name, exact: true });
const worn = (page: Page) => page.getByRole('list', { name: 'Worn pieces', exact: true });
const section = (page: Page, name: string) => page.getByRole('group', { name: 'Wardrobe sections' }).getByRole('button', { name });

test('clicking a piece puts it on her at once, and she can take it off again', async ({ page }) => {
  await page.goto('/muse');
  await expect(worn(page)).not.toContainText('Mini handbag');
  await piece(page, 'Mini handbag').click();
  await expect(piece(page, 'Mini handbag')).toHaveAttribute('aria-pressed', 'true');
  await expect(worn(page)).toContainText('Mini handbag');
  await page.getByRole('button', { name: 'Take off Mini handbag' }).click();
  await expect(worn(page)).not.toContainText('Mini handbag');
  await expect(piece(page, 'Mini handbag')).toHaveAttribute('aria-pressed', 'false');
  // Her base layer and hair can never come off.
  await expect(page.getByRole('button', { name: /^Take off (Base layer|Side ponytail)/ })).toHaveCount(0);
});

test('shoes and accessories change independently, and a colourway can be picked', async ({ page }) => {
  await page.goto('/muse');
  await piece(page, 'Mini handbag').click();
  await page.getByRole('button', { name: 'Platform heels in Lavender' }).click();
  await expect(page.getByRole('button', { name: 'Platform heels in Lavender' })).toHaveAttribute('aria-pressed', 'true');
  // The dress keeps its own colour.
  await expect(page.getByRole('button', { name: 'Ruffle dress in Burgundy' })).toHaveAttribute('aria-pressed', 'true');
  await expect(worn(page)).toContainText('Mini handbag');
  await page.getByRole('button', { name: 'Ruffle dress, Dress' }).click();
  await page.getByRole('group', { name: 'Colours for Ruffle dress' }).getByRole('button', { name: 'Peach' }).click();
  await expect(page.getByRole('button', { name: 'Ruffle dress in Peach' })).toHaveAttribute('aria-pressed', 'true');
});

test('what she wears persists across reloads', async ({ page }) => {
  await page.goto('/muse');
  await piece(page, 'Mini handbag').click();
  await page.getByRole('button', { name: 'Ruffle dress in Plum' }).click();
  await page.getByRole('group', { name: 'Wardrobe sections' }).getByRole('button', { name: 'Her look' }).click();
  await page.getByRole('group', { name: 'Skin tone' }).getByRole('button', { name: 'Cocoa' }).click();
  await page.reload();
  await expect(worn(page)).toContainText('Mini handbag');
  await expect(page.getByRole('button', { name: 'Ruffle dress in Plum' })).toHaveAttribute('aria-pressed', 'true');
  await section(page, 'Her look').click();
  await expect(page.getByRole('group', { name: 'Skin tone' }).getByRole('button', { name: 'Cocoa' })).toHaveAttribute('aria-pressed', 'true');
});

test('her look from before the closet existed carries over', async ({ browser }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    if (localStorage.getItem('orca.muse.v1')) return;
    localStorage.setItem('orca.muse.v1', JSON.stringify({ state: { look: { outfitColor: '#c3a8f0', jewelry: ['scorpio-pendant', 'star-cuffs'], accessory: 'handbag' } }, version: 1 }));
  });
  const page = await context.newPage();
  await page.goto('/muse');
  await expect(page.getByRole('button', { name: 'Ruffle dress in Lavender' })).toHaveAttribute('aria-pressed', 'true');
  await expect(worn(page)).toContainText('Mini handbag');
  await expect(worn(page)).toContainText('Scorpio pendant');
  await context.close();
});

test('undo and redo walk back through her looks, by button and by keyboard', async ({ page }) => {
  await page.goto('/muse');
  const undo = page.getByRole('button', { name: /Undo/ });
  const redo = page.getByRole('button', { name: /Redo/ });
  await expect(undo).toBeDisabled();
  await piece(page, 'Mini handbag').click();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(worn(page)).not.toContainText('Mini handbag');
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(worn(page)).toContainText('Mini handbag');
  await piece(page, 'Mini handbag').focus();
  await page.keyboard.press('Control+z');
  await expect(worn(page)).not.toContainText('Mini handbag');
  await page.keyboard.press('Control+Shift+z');
  await expect(worn(page)).toContainText('Mini handbag');
});

test('outfits can be saved, worn again, gathered into collections and compared', async ({ page }) => {
  await page.goto('/muse');
  await piece(page, 'Mini handbag').click();
  await section(page, 'Outfits').click();
  await page.getByLabel('Outfit name').fill('Brunch');
  await page.getByRole('button', { name: 'Save outfit' }).click();
  await expect(page.getByRole('button', { name: 'Wear Brunch' })).toBeVisible();

  await page.getByRole('button', { name: 'Take off Mini handbag' }).click();
  await page.getByRole('button', { name: 'Wear Brunch' }).click();
  await expect(worn(page)).toContainText('Mini handbag');

  await page.getByLabel('Collection name').fill('Summer');
  await page.getByRole('button', { name: 'Create collection' }).click();
  await page.getByLabel('Add Brunch to a collection').selectOption({ label: 'Summer' });
  await page.locator('summary', { hasText: 'Summer' }).click();
  await expect(page.getByRole('list', { name: 'Looks in Summer' })).toContainText('Brunch');

  // Compare what she wears now against Brunch.
  await page.getByLabel('Right look').selectOption({ label: 'Brunch' });
  await page.getByRole('button', { name: 'Compare side by side' }).click();
  const compare = page.getByRole('group', { name: 'Compare looks' }).filter({ has: page.getByRole('figure') });
  await expect(compare.getByRole('figure')).toHaveCount(2);
  await expect(compare.getByRole('figure').nth(0)).toContainText('Wearing now');
  await expect(compare.getByRole('figure').nth(1)).toContainText('Brunch');
  await page.getByRole('button', { name: 'Exit compare' }).click();
  await expect(page.getByRole('figure')).toHaveCount(0);
});

test('on the runway she changes into her next saved look at the turn', async ({ page }) => {
  await page.goto('/muse');
  await section(page, 'Outfits').click();
  await page.getByLabel('Outfit name').fill('Plain');
  await page.getByRole('button', { name: 'Save outfit' }).click();
  await section(page, 'Pieces').click();
  await piece(page, 'Mini handbag').click();
  await section(page, 'Outfits').click();
  await page.getByLabel('Outfit name').fill('Bag day');
  await page.getByRole('button', { name: 'Save outfit' }).click();
  await expect(worn(page)).toContainText('Mini handbag');

  await page.getByRole('group', { name: 'Runway' }).getByRole('button').click();
  // She is in "Bag day", so the next look is "Plain": the bag comes off at the turn.
  await expect(page.getByRole('status').filter({ hasText: 'Next look: Plain' })).toBeVisible({ timeout: 60_000 });
  await expect(worn(page)).not.toContainText('Mini handbag');
});

test('a locked piece stays disabled until its milestone', async ({ page }) => {
  await page.goto('/muse');
  await expect(piece(page, 'Gold hoops')).toBeDisabled();
  await expect(page.getByText('Unlocks with Stylist')).toBeVisible();
  await section(page, 'Her look').click();
  await expect(page.getByRole('group', { name: 'Environment' }).getByRole('button', { name: 'Pastel twilight terrace' })).toBeEnabled();
});

test('the category and favourite filters narrow the boutique', async ({ page }) => {
  await page.goto('/muse');
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /Jewelry/ }).click();
  // The private catalogue adds more jewellery, so only the built-in pendant is asserted by name.
  await expect(pieces(page).getByRole('listitem').filter({ hasText: 'Scorpio pendant' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Favourite Scorpio pendant' }).click();
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /Favourites/ }).click();
  await expect(pieces(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'All' }).click();
  await page.getByLabel('Search pieces').fill('halo');
  await expect(pieces(page).getByRole('listitem')).toHaveCount(1);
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
  await page.goto('/muse');
  for (const name of ['Outfits', 'Her look', 'Pieces']) {
    await section(page, name).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, name).toBeLessThanOrEqual(0);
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
  await section(page, 'Her look').click();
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
