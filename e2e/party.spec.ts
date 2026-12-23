import { expect, test, type Page } from '@playwright/test';
import { addEveryGoogleUserAsHost, addSongs, joinParty, openWindow, player, resetEmulators, signInWithFakeGoogle } from './helpers';

// A whole party, the way the real TV test will go: one TV, three phones plus the host's phone,
// ten songs, and nobody touches the TV after Start. The player is scripted; songs end when the
// test says so. Needs the emulators (npm run test:e2e starts them).

const LEO = ['Bohemian Rhapsody', 'Sweet Caroline', 'Dancing Queen'] as const;
const MIA = ['Halo', 'Ikaw', 'Torete'] as const;
const SAM = ['Narda', 'Despacito', 'Gangnam Style', 'Lemon'] as const;
const singerOf = (title: string) => ((LEO as readonly string[]).includes(title) ? 'Leo' : (MIA as readonly string[]).includes(title) ? 'Mia' : 'Sam');
// Everyone adds in turns, so first come, first served (the default) gives this order.
const ORDER = [LEO[0], MIA[0], SAM[0], LEO[1], MIA[1], SAM[1], LEO[2], MIA[2], SAM[2], SAM[3]] as const;
const ID_OF: Record<string, string> = {
  'Bohemian Rhapsody': 'e2eQueen0001', Halo: 'e2eHalo00001', 'Sweet Caroline': 'e2eSweetCar1',
  'Dancing Queen': 'e2eDancing01', Ikaw: 'e2eIkaw00001', Torete: 'e2eTorete001', Narda: 'e2eNarda0001',
  Despacito: 'e2eDespacit1', 'Gangnam Style': 'e2eGangnam01', Lemon: 'e2eLemon0001',
};

const nowCard = (tv: Page) => tv.getByTestId('now-card');
// The TV goes full screen when the party starts. This is the button on the screen, as a remote would press.
async function leaveFullScreen(tv: Page) {
  await tv.getByTestId('fs-overlay').getByRole('button', { name: 'Exit full screen' }).click();
  await expect(tv.getByTestId('fs-overlay')).toHaveCount(0);
}
async function expectSinging(tv: Page, singer: string, title: string) {
  // The new song's name first (the old card may still be up), then wait out the 5 s Next up card.
  await expect(nowCard(tv)).toContainText(title, { timeout: 15_000 });
  await expect(nowCard(tv)).toContainText(singer);
  await expect(nowCard(tv)).toContainText('Now singing', { timeout: 15_000 });
}

test.beforeEach(resetEmulators);

test('a ten-song party with three singers runs without touching the TV', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const tvWin = await openWindow(browser, baseURL!, 'tv');
  const tv = tvWin.page;
  const [leoWin, miaWin, samWin, hostWin] = await Promise.all(
    [0, 1, 2, 3].map(() => openWindow(browser, baseURL!, 'phone')),
  );
  const [leo, mia, sam, host] = [leoWin!.page, miaWin!.page, samWin!.page, hostWin!.page];

  // --- The host opens Stage and gets a party -------------------------------------------------
  await test.step('the host signs in on the TV, is added by the owner, and a party appears', async () => {
    await tv.goto('stage');
    await signInWithFakeGoogle(tv, () => tv.getByRole('button', { name: 'Sign in with Google' }).click());
    // A new Google account is not on the owner's list yet, so Stage says so and makes no party.
    await expect(tv.getByRole('alert')).toContainText('not allowed to host');
    await expect(tv.getByLabel('Room code')).toHaveCount(0);
    // The owner adds it in the Firebase console (here: the emulators' REST API), and Stage is reloaded.
    await addEveryGoogleUserAsHost();
    await tv.reload();
    await expect(tv.getByLabel('Room code')).toHaveText(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
    await expect(tv.getByAltText('QR code to join the party')).toBeVisible();
    await expect(tv.getByRole('button', { name: 'End party' })).toHaveCount(0); // not started yet
  });
  const session = await tv.evaluate(() => JSON.parse(localStorage.getItem('guestlight.stage.session')!) as { code: string; joinKey: string });
  const joinPath = `r/${session.code}#k=${session.joinKey}`;

  await test.step('a wrong key is turned away, without saying why', async () => {
    const stranger = await openWindow(browser, baseURL!, 'phone');
    await stranger.page.goto(`r/${session.code}#k=ZZZZZZZZ`);
    await stranger.page.getByLabel('Your name').fill('Eve');
    await stranger.page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(stranger.page.getByRole('alert')).toContainText(/could not join/i);
    await expect(stranger.page.getByRole('tab', { name: 'Find' })).toHaveCount(0);
    await stranger.context.close();
  });

  await test.step('guests join early and are told to wait for the host', async () => {
    await joinParty(leo, joinPath, 'Leo');
    await expect(leo.getByRole('status').first()).toContainText('Waiting for the host');
    await addSongs(leo, LEO[0]);
    await joinParty(mia, joinPath, 'Mia');
    await joinParty(sam, joinPath, 'Sam');
    await expect(tv.getByText('Leo').first()).toBeVisible(); // the TV sees the queue
  });

  await test.step('the TV starts with the Enter key, as a TV remote would', async () => {
    await tv.keyboard.press('Enter');
    await expect(tv.getByTestId('player-frame')).toBeVisible();
    await expectSinging(tv, 'Leo', LEO[0]);
    expect(await player(tv).lastLoaded()).toMatchObject({ videoId: ID_OF[LEO[0]] });
    await expect(leo.getByText(/waiting for the host/i)).toHaveCount(0);
  });

  await test.step('in full screen the video fills the TV with the song and Up next in the corner', async () => {
    const overlay = tv.getByTestId('fs-overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay.getByAltText('QR code to join the party')).toHaveCount(0);
    await expect(overlay.getByLabel('Room code')).toHaveCount(0);
    await expect(overlay.getByRole('heading', { name: 'Up next' })).toBeVisible();
    await expect(overlay).toContainText(LEO[0]);
    await expect(overlay).toContainText('Leo');
    await expect(tv.getByRole('button', { name: 'End party' })).toHaveCount(0); // the side rail is out of the way
    await leaveFullScreen(tv);
    await expect(tv.getByRole('button', { name: 'End party' })).toBeVisible();
  });

  await test.step('the host signs in on their phone and joins as a singer', async () => {
    await host.goto(joinPath);
    await signInWithFakeGoogle(host, () => host.getByRole('button', { name: 'Sign in with Google' }).click());
    // Signing in reopens the room as the host's; wait for the join form to settle before typing.
    await expect(host.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
    await expect(host.getByLabel('Your name')).toBeVisible();
    await host.getByLabel('Your name').fill('Host');
    await host.getByRole('button', { name: 'Join', exact: true }).click();
    await host.getByRole('tab', { name: 'Now Playing' }).click();
    await expect(host.getByRole('group', { name: 'Host controls' })).toBeVisible();
    await expect(leo.getByRole('group', { name: 'Host controls' })).toHaveCount(0);
  });

  await test.step('everyone queues songs in turns, ten in all', async () => {
    // Leo's first song is already playing. Take turns, so the order is easy to see.
    await addSongs(mia, MIA[0]);
    await addSongs(sam, SAM[0]);
    await addSongs(leo, LEO[1]);
    await addSongs(mia, MIA[1]);
    await addSongs(sam, SAM[1]);
    await addSongs(leo, LEO[2]);
    await addSongs(mia, MIA[2]);
    await addSongs(sam, SAM[2], SAM[3]);
    // The TV shows who is up next, in queue order.
    const upNext = tv.getByRole('list').first();
    await expect(upNext.getByRole('listitem').first()).toContainText(`Mia · ${MIA[0]}`);
    await expect(upNext.getByRole('listitem').nth(1)).toContainText(`Sam · ${SAM[0]}`);
    await expect(upNext.getByRole('listitem').nth(2)).toContainText(`Leo · ${LEO[1]}`);
    await sam.getByRole('tab', { name: 'Now Playing' }).click();
    await expect(sam.getByTestId('my-place')).toContainText("You're 3rd");
  });

  // --- Playing the queue ---------------------------------------------------------------------
  const sequence: string[] = [LEO[0]];

  await test.step('songs play in turn and clear as they end', async () => {
    await player(tv).end(); // Leo's first song finishes
    await expectSinging(tv, 'Mia', MIA[0]);
    sequence.push(MIA[0]);
  });

  await test.step('a singer can stop their own song, and only theirs', async () => {
    await mia.getByRole('tab', { name: 'Now Playing' }).click();
    await expect(sam.getByRole('button', { name: 'Stop my song' })).toHaveCount(0);
    await mia.getByRole('button', { name: 'Stop my song' }).click();
    await mia.getByRole('button', { name: 'Yes, stop my song' }).click();
    await expectSinging(tv, 'Sam', SAM[0]);
    sequence.push(SAM[0]);
  });

  await test.step('the host phone can pause, resume and skip', async () => {
    await host.getByRole('button', { name: 'Pause' }).click();
    await expect(nowCard(tv)).toContainText('Paused');
    await expect.poll(() => player(tv).state()).toBe('paused');
    await host.getByRole('button', { name: 'Resume' }).click();
    await expect.poll(() => player(tv).state()).toBe('playing');
    await host.getByRole('button', { name: 'Skip' }).click();
    await expectSinging(tv, 'Leo', LEO[1]);
    sequence.push(LEO[1]);
  });

  await test.step('reloading the TV mid-song carries on from where it was', async () => {
    await tv.reload();
    await tv.getByRole('button', { name: 'Start the party' }).waitFor();
    await tv.keyboard.press('Enter');
    await expect.poll(async () => (await player(tv).lastLoaded())?.videoId).toBe(ID_OF[LEO[1]]);
    await expectSinging(tv, 'Leo', LEO[1]);
    await leaveFullScreen(tv);
  });

  await test.step('the rest of the queue plays in order', async () => {
    for (const title of ORDER.slice(4)) {
      await player(tv).end();
      await expectSinging(tv, singerOf(title), title);
      sequence.push(title);
    }
    expect(sequence).toEqual([...ORDER]);
    await player(tv).end(); // the last song ends
    await expect(nowCard(tv)).toHaveCount(0);
    await expect(tv.getByText(/Nothing queued yet/)).toBeVisible();
  });

  await test.step('Recently sung lets a guest sing a song again', async () => {
    await leo.getByRole('tab', { name: 'Now Playing' }).click();
    await leo.getByRole('button', { name: `Sing ${LEO[2]} again` }).click();
    await expect(leo.getByTestId('my-place')).toContainText(/You're (1st|singing now)/);
    await expect(tv.getByTestId('now-card')).toContainText(LEO[2], { timeout: 15_000 });
  });

  await test.step('ending the party ends it for everyone', async () => {
    await tv.getByRole('button', { name: 'End party' }).click();
    await tv.getByRole('button', { name: 'Yes, end the party' }).click();
    await expect(tv.getByRole('heading', { name: 'Party ended' })).toBeVisible();
    await expect(mia.getByRole('heading', { name: 'This party has ended' })).toBeVisible();
    await expect(sam.getByRole('heading', { name: 'This party has ended' })).toBeVisible();
  });

  await Promise.all([tvWin, leoWin!, miaWin!, samWin!, hostWin!].map((w) => w.context.close()));
});
