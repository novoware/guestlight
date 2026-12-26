import { expect, test, type BrowserContext } from '@playwright/test';
import { addEveryGoogleUserAsHost, joinParty, openWindow, player, resetEmulators, signInWithFakeGoogle } from './helpers';

// A guest brings a song by pasting a YouTube link. YouTube's oEmbed answer is replaced by canned
// ones; the TV, the guest's phone and Studio are real, against the emulators.

const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents';
const GOOD = 'Q1w2E3r4T5y';
const LONG = 'L0ng1ongV1d';
const BLOCKED = 'Bl0ck3dVid1';

const ANSWERS: Record<string, { status: number; body: unknown }> = {
  [GOOD]: { status: 200, body: { title: 'Brought By A Guest (Lyrics)', author_name: 'Some Channel' } },
  [LONG]: { status: 200, body: { title: 'Ten Hour Loop', author_name: 'Loop Channel' } },
  [BLOCKED]: { status: 401, body: 'Unauthorized' },
};

async function fakeOEmbed(context: BrowserContext) {
  await context.route('https://www.youtube.com/oembed**', async (route) => {
    const watch = new URL(route.request().url()).searchParams.get('url') ?? '';
    const id = new URL(watch).searchParams.get('v') ?? '';
    const answer = ANSWERS[id] ?? { status: 400, body: 'Bad Request' };
    await route.fulfill({
      status: answer.status,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body),
    });
  });
  await context.route('https://i.ytimg.com/**', (route) => route.abort());
}

async function googleUserId() {
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-guestlight/accounts:batchGet?maxResults=100', {
    headers: { Authorization: 'Bearer owner' },
  });
  const { users = [] } = (await res.json()) as { users?: { localId: string; providerUserInfo?: { providerId: string }[] }[] };
  return users.find((u) => u.providerUserInfo?.some((p) => p.providerId === 'google.com'))!.localId;
}

test.beforeEach(resetEmulators);

test('a guest pastes a link, the TV plays it, and the host finds it in Guest picks', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const tvWin = await openWindow(browser, baseURL!, 'tv');
  const guestWin = await openWindow(browser, baseURL!, 'phone');
  const studioWin = await openWindow(browser, baseURL!, 'tv');
  const [tv, guest, studio] = [tvWin.page, guestWin.page, studioWin.page];
  await fakeOEmbed(guestWin.context);
  await studioWin.context.route('https://www.youtube.com/**', (route) => route.abort());

  await test.step('the host starts a party', async () => {
    await tv.goto('stage');
    await signInWithFakeGoogle(tv, () => tv.getByRole('button', { name: 'Sign in with Google' }).click());
    await expect(tv.getByRole('alert')).toContainText('not allowed to host');
    await addEveryGoogleUserAsHost();
    await tv.reload();
    await expect(tv.getByLabel('Room code')).toHaveText(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
  });
  const session = await tv.evaluate(() => JSON.parse(localStorage.getItem('guestlight.stage.session')!) as { code: string; joinKey: string });
  const joinPath = `r/${session.code}#k=${session.joinKey}`;

  await test.step('a guest joins and tries three links', async () => {
    await joinParty(guest, joinPath, 'Leo');
    await tv.keyboard.press('Enter');
    await expect(tv.getByTestId('player-frame')).toBeVisible();

    await guest.getByRole('button', { name: 'Paste a YouTube link' }).click();
    // A link YouTube does not know, and one the owner blocked from embedding, are turned away.
    await guest.getByLabel('YouTube link').fill('https://youtu.be/NoSuchVid01');
    await guest.getByRole('button', { name: 'Check link' }).click();
    await expect(guest.getByRole('alert')).toContainText('cannot find that video');
    await guest.getByLabel('YouTube link').fill(`https://youtu.be/${BLOCKED}`);
    await guest.getByRole('button', { name: 'Check link' }).click();
    await expect(guest.getByRole('alert')).toContainText('does not allow it to play outside YouTube');
    await expect(guest.getByRole('button', { name: 'Add to Now Playing' })).toHaveCount(0);
    // A good one can be added.
    await guest.getByLabel('YouTube link').fill(`https://youtu.be/${GOOD}`);
    await guest.getByRole('button', { name: 'Check link' }).click();
    await expect(guest.getByText('Brought By A Guest (Lyrics)')).toBeVisible();
    await guest.getByRole('button', { name: 'Add to Now Playing' }).click();
    await expect(guest.getByLabel('YouTube link')).toHaveCount(0);
  });

  await test.step('the TV plays it under the guest\'s title, and it is marked as from a link', async () => {
    await expect(tv.getByTestId('now-card')).toContainText('Brought By A Guest (Lyrics)', { timeout: 15_000 });
    await expect(tv.getByTestId('now-card')).toContainText('Now singing', { timeout: 15_000 });
    expect(await player(tv).lastLoaded()).toMatchObject({ videoId: GOOD });
    await guest.getByRole('tab', { name: 'Now Playing' }).click();
    await expect(guest.getByText(/from link/)).toBeVisible();
  });

  await test.step('a link song that turns out too long is skipped by the TV', async () => {
    await guest.getByRole('tab', { name: 'Find' }).click();
    await guest.getByRole('button', { name: 'Paste a YouTube link' }).click();
    await guest.getByLabel('YouTube link').fill(`https://youtu.be/${LONG}`);
    await guest.getByRole('button', { name: 'Check link' }).click();
    await guest.getByRole('button', { name: 'Add to Now Playing' }).click();
    // The first song finishes (213 s long), then the long one starts and reports 10 hours.
    await tv.evaluate(() => {
      const p = window.__guestlightPlayer!;
      p.duration = 213;
      p.emit.playing();
      p.position = 1_000_000;
      p.emit.ended();
    });
    await expect(tv.getByTestId('now-card')).toContainText('Ten Hour Loop', { timeout: 15_000 });
    await expect(tv.getByTestId('now-card')).toContainText('Now singing', { timeout: 15_000 });
    await tv.evaluate(() => {
      const p = window.__guestlightPlayer!;
      p.duration = 36_000;
      p.emit.playing();
    });
    await expect(tv.getByTestId('now-card')).toHaveCount(0, { timeout: 15_000 }); // skipped, and nothing is left to play
  });

  const hostUid = await googleUserId();

  await test.step('only the song that was sung is saved for the host', async () => {
    await expect
      .poll(async () => {
        const res = await fetch(`${DOCS}/libraries/${hostUid}/picks`, { headers: { Authorization: 'Bearer owner' } });
        const body = (await res.json()) as { documents?: { name: string; fields: { title: { stringValue: string }; durationSec?: { integerValue: string } } }[] };
        return (body.documents ?? []).map((d) => [d.name.split('/').pop(), d.fields.title.stringValue, d.fields.durationSec?.integerValue]);
      }, { timeout: 15_000 })
      .toEqual([[GOOD, 'Brought By A Guest (Lyrics)', '213']]);
  });

  await test.step('Studio shows it under Guest picks', async () => {
    await studio.goto('studio');
    await signInWithFakeGoogle(studio, () => studio.getByRole('button', { name: 'Sign in with Google' }).click());
    await expect(studio.getByTestId('publish-status')).toBeVisible();
    await studio.getByRole('tab', { name: 'Add songs' }).click();
    await studio.getByRole('tab', { name: 'Guest picks' }).click();
    await expect(studio.getByRole('heading', { name: 'Brought By A Guest (Lyrics)' })).toBeVisible();
    await expect(studio.getByText(/Some Channel · 3:33 · sung once/)).toBeVisible();
    await studio.getByRole('button', { name: 'Dismiss' }).click();
    await studio.getByRole('button', { name: 'Yes, dismiss' }).click();
    await expect(studio.getByTestId('no-picks')).toBeVisible();
  });
});
