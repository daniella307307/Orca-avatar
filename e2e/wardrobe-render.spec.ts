import { expect, test, type Page } from '@playwright/test';

// Builtin items only: CI has no private wardrobe files.
const base = { item: 'builtin/base-innerwear', variant: 'default' };
const hair = { item: 'builtin/stand-in-hair', variant: 'default' };
const dress = { item: 'builtin/stand-in-dress', variant: 'burgundy' };
const shoes = { item: 'builtin/stand-in-shoes', variant: 'burgundy' };

// Loading the VRM and building garments under SwiftShader with parallel workers
// can outlast the default 15 s expect timeout; on a GPU it takes ~3 s.
const AVATAR_LOAD = { timeout: 45_000 };

const open = (page: Page, outfit: object) => page.goto(`/muse?outfit=${encodeURIComponent(JSON.stringify(outfit))}`);
const rendered = (page: Page) => page.evaluate(() => document.documentElement.dataset.wardrobeItems ?? '');

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

test('a builtin outfit renders without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, { base, hair, dress, shoes });
  await expect(page.locator('canvas')).toHaveCount(1);
  await expect.poll(() => rendered(page), AVATAR_LOAD).toContain('builtin/stand-in-dress');
  expect(await rendered(page)).toContain('builtin/stand-in-shoes');
  expect(errors).toEqual([]);
});

test('without the dress the base layer is what she wears', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, { base, hair, shoes });
  await expect.poll(() => rendered(page), AVATAR_LOAD).toContain('builtin/base-innerwear');
  const items = await rendered(page);
  expect(items).not.toContain('builtin/stand-in-dress');
  expect(items).toContain('builtin/stand-in-shoes');
  expect(errors).toEqual([]);
});
