import { expect, test } from '@playwright/test';
import { addEveryGoogleUserAsHost, resetEmulators, signInWithFakeGoogle } from './helpers';

// The host builds a library in Studio and publishes it, against the real Firestore emulator:
// the first publish (starter songs in), an edit, a publish, and a reload that finds it all there.

const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents';

async function storedLibraries() {
  const res = await fetch(`${DOCS}/libraries`, { headers: { Authorization: 'Bearer owner' } });
  const body = (await res.json()) as { documents?: { name: string; fields: Record<string, { integerValue?: string }> }[] };
  return (body.documents ?? []).map((d) => ({
    version: Number(d.fields.version?.integerValue),
    songCount: Number(d.fields.songCount?.integerValue),
    chunkCount: Number(d.fields.chunkCount?.integerValue),
  }));
}

test('a host builds a library in Studio, publishes it, and finds it there after a reload', async ({ page }) => {
  await resetEmulators();
  await page.goto('studio');

  await test.step('signs in with Google', async () => {
    await signInWithFakeGoogle(page, () => page.getByRole('button', { name: 'Sign in with Google' }).click());
    await expect(page.getByTestId('publish-status')).toContainText('Nothing is published yet'); // signed in
    await addEveryGoogleUserAsHost(); // the owner puts the account on the list of hosts
  });

  await test.step('imports the starter songs', async () => {
    await page.getByRole('tab', { name: 'Import / Export' }).click();
    await page.getByRole('button', { name: 'Add the starter songs' }).click();
    await expect(page.getByTestId('import-preview')).toContainText('30 new songs');
    await page.getByRole('button', { name: 'Add to library' }).click();
    await expect(page.getByTestId('publish-status')).toContainText('unpublished changes');
  });

  await test.step('edits a song', async () => {
    await page.getByRole('tab', { name: 'Songs' }).click();
    await page.getByLabel('Search songs').fill('bohemian');
    await page.getByRole('button', { name: 'Edit Bohemian Rhapsody' }).click();
    await page.getByLabel('Title').fill('Bohemian Rhapsody (Studio Version)');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'Bohemian Rhapsody (Studio Version)' })).toBeVisible();
  });

  await test.step('publishes', async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByTestId('publish-status')).toContainText('Published as version 1');
    expect(await storedLibraries()).toEqual([{ version: 1, songCount: 30, chunkCount: 1 }]);
  });

  await test.step('finds the same library after a reload', async () => {
    await page.reload();
    await expect(page.getByTestId('publish-status')).toContainText('Everything is published (version 1)');
    await page.getByLabel('Search songs').fill('bohemian');
    await expect(page.getByRole('heading', { name: 'Bohemian Rhapsody (Studio Version)' })).toBeVisible();
  });

  await test.step('a second publish makes version 2 and only that one library exists', async () => {
    await page.getByRole('checkbox', { name: 'Select Bohemian Rhapsody (Studio Version)' }).check();
    await page.getByLabel('Genre to add').fill('Anthem');
    await page.getByRole('button', { name: 'Add genre' }).click();
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByTestId('publish-status')).toContainText('Published as version 2');
    expect(await storedLibraries()).toEqual([{ version: 2, songCount: 30, chunkCount: 1 }]);
  });
});
