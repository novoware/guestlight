import { expect, test } from '@playwright/test';

test('Stage loads at /stage and asks the host to sign in', async ({ page }) => {
  await page.goto('stage');
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
});

test('Remote loads at /r/:code and explains a link that cannot be a party', async ({ page }) => {
  await page.goto('r/ABCD'); // no vowels in party codes
  await expect(page.getByTestId('remote')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('does not look right');
});

test('the home page has a box to type a party code', async ({ page }) => {
  await page.goto('');
  await expect(page.getByLabel('Party code')).toBeVisible();
});

test('Studio loads at /studio', async ({ page }) => {
  await page.goto('studio');
  await expect(page.getByTestId('studio')).toBeVisible();
});

test('web manifest is served with the right scope', async ({ request }) => {
  const res = await request.get('manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.scope).toBe('/guestlight/');
});
