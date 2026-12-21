import { expect, test } from '@playwright/test';

test('Stage loads at /stage and asks the host to sign in', async ({ page }) => {
  await page.goto('stage');
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
});

test('Remote loads at /r/:code and shows the room code', async ({ page }) => {
  await page.goto('r/ABCD');
  await expect(page.getByTestId('remote')).toContainText('ABCD');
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
