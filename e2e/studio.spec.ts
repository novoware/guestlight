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
    await page.getByRole('tab', { name: 'Songs', exact: true }).click();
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

// Adds songs from YouTube with the host's own key. YouTube itself is replaced by canned answers,
// so the test checks what Studio asks for and keeps, not YouTube.
test('a host saves a YouTube key, adds a song by link and from a search, and publishes', async ({ page }) => {
  const KEY = 'e2e-fake-key-123';
  const ID_LINK = 'Q1w2E3r4T5y';
  const ID_FOUND = 'Z9x8C7v6B5n';
  const item = (id: string, title: string, over: { embeddable?: boolean } = {}) => ({
    id,
    snippet: { title, channelTitle: 'Sing King', liveBroadcastContent: 'none' },
    contentDetails: { duration: 'PT3M45S' },
    status: { embeddable: over.embeddable ?? true, privacyStatus: 'public' },
  });
  const all = [
    item('dQw4w9WgXcQ', 'Key test'),
    item(ID_LINK, 'Queen - Somebody To Love (Karaoke Version)'),
    item(ID_FOUND, 'Abba - Waterloo (Karaoke Version)'),
    item('Bn1m2V3c4X5', 'Blocked - Song (Karaoke)', { embeddable: false }),
  ];
  const seen = { keys: new Set<string>(), searches: 0 };

  await page.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    const url = new URL(route.request().url());
    seen.keys.add(url.searchParams.get('key') ?? '');
    if (url.pathname.endsWith('/search')) {
      seen.searches += 1;
      return route.fulfill({ json: { items: [ID_FOUND, 'Bn1m2V3c4X5'].map((videoId) => ({ id: { videoId } })) } });
    }
    const ids = (url.searchParams.get('id') ?? '').split(',');
    return route.fulfill({ json: { items: all.filter((v) => ids.includes(v.id)) } });
  });
  // The preview player is not under test; keep the page from reaching YouTube.
  await page.route('https://www.youtube.com/**', (route) => route.abort());

  await resetEmulators();
  await page.goto('studio');
  await signInWithFakeGoogle(page, () => page.getByRole('button', { name: 'Sign in with Google' }).click());
  await expect(page.getByTestId('publish-status')).toContainText('Nothing is published yet');
  await addEveryGoogleUserAsHost();

  await test.step('saves the key in this browser only', async () => {
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByLabel('Paste your key').fill(KEY);
    await page.getByRole('button', { name: 'Save key' }).click();
    await expect(page.getByTestId('key-status')).toContainText('A key is saved');
    await expect(page.locator('body')).not.toContainText(KEY);
    await page.reload();
    await page.getByRole('tab', { name: 'Settings' }).click();
    await expect(page.getByTestId('key-status')).toContainText('A key is saved'); // still there after a reload
  });

  await test.step('adds a song by link', async () => {
    await page.getByRole('tab', { name: 'Add songs' }).click();
    await page.getByLabel('YouTube link').fill(`https://youtu.be/${ID_LINK}`);
    await page.getByRole('button', { name: 'Look up' }).click();
    await page.getByRole('button', { name: /^Add Queen/ }).click();
    await expect(page.getByLabel('New singer name')).toHaveValue('Queen'); // Queen is not in the library yet, so it is typed in
    await page.getByRole('button', { name: 'Add to library' }).click();
    await expect(page.getByTestId('add-status')).toContainText('Added “Somebody To Love”');
  });

  await test.step('adds a song from a search, leaving out the video that cannot be embedded', async () => {
    await page.getByLabel('Search YouTube').fill('abba waterloo karaoke');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('heading', { name: 'Abba - Waterloo (Karaoke Version)' })).toBeVisible();
    await expect(page.getByText('1 result was left out')).toBeVisible();
    await expect(page.getByTestId('searches-left')).toContainText('99 of 100');
    await page.getByRole('button', { name: /^Add Abba/ }).click();
    await page.getByRole('button', { name: 'Add to library' }).click();
    await expect(page.getByTestId('add-status')).toContainText('Added “Waterloo”');
  });

  await test.step('publishes both, and the key is nowhere in Firestore', async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByTestId('publish-status')).toContainText('Published as version 1');
    expect(await storedLibraries()).toEqual([{ version: 1, songCount: 2, chunkCount: 1 }]);
    const everything = await (await fetch(`${DOCS}/libraries?pageSize=100`, { headers: { Authorization: 'Bearer owner' } })).text();
    const chunks = await (await fetch(`${DOCS}/libraries/${(JSON.parse(everything).documents[0].name as string).split('/').pop()}/chunks`, { headers: { Authorization: 'Bearer owner' } })).text();
    expect(everything + chunks).not.toContain(KEY);
    expect(chunks).toContain('Somebody To Love');
  });

  expect([...seen.keys]).toEqual([KEY]); // the key goes to YouTube and nowhere else
  expect(seen.searches).toBe(1);
});

// Gemini and YouTube are answered here with canned replies: the test checks Studio's own flow,
// through the real Gemini SDK, not what either service would say.
test('a host asks the curator for songs, approves what it found, and publishes', async ({ page }) => {
  const ID = 'Cu7at0r1234';
  const found = {
    id: ID,
    snippet: { title: 'Queen - Flash (Karaoke Version)', channelTitle: 'Sing King', liveBroadcastContent: 'none' },
    contentDetails: { duration: 'PT2M50S' },
    status: { embeddable: true, privacyStatus: 'public' },
  };
  await page.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/search')) return route.fulfill({ json: { items: [{ id: { videoId: ID } }] } });
    return route.fulfill({ json: { items: [found] } });
  });
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const body = route.request().postData() ?? '';
    const answer = body.includes('Suggest songs')
      ? { songs: [{ title: 'Flash', artist: 'Queen', language: 'English', genres: ['Rock'] }] }
      : body.includes('choose the video')
        ? { picks: [{ song: 0, video: 0 }] }
        : { name: 'Queen', aliases: [], language: 'English' };
    await route.fulfill({
      json: { id: 'i', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }] },
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.route('https://www.youtube.com/**', (route) => route.abort());

  await resetEmulators();
  await page.goto('studio');
  await signInWithFakeGoogle(page, () => page.getByRole('button', { name: 'Sign in with Google' }).click());
  await expect(page.getByTestId('publish-status')).toContainText('Nothing is published yet');
  await addEveryGoogleUserAsHost();

  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByLabel('Paste your key').fill('e2e-youtube');
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByTestId('key-status')).toContainText('A key is saved');
  await page.getByLabel('Paste your Gemini key').fill('e2e-gemini');
  await page.getByRole('button', { name: 'Save Gemini settings' }).click();
  await expect(page.getByTestId('ai-status')).toContainText('A Gemini key is saved');

  await page.getByRole('tab', { name: 'Add songs' }).click();
  await page.getByRole('tab', { name: 'AI curator' }).click();
  await page.getByLabel('What songs do you want?').fill('a Queen song');
  await page.getByRole('button', { name: 'Suggest songs' }).click();
  await page.getByRole('button', { name: 'Find videos for 1 song' }).click();
  await page.getByRole('button', { name: 'Approve Flash' }).click();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByTestId('publish-status')).toContainText('Published as version 1');
});
