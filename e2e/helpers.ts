import { devices, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Wipes the emulators, so each run starts from nothing.
export async function resetEmulators() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-guestlight/databases/(default)/documents', { method: 'DELETE' });
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-guestlight/accounts', { method: 'DELETE' });
}

// What the owner does in the Firebase console: look up a Google user's UID (Authentication → Users)
// and add the document hosts/<uid> with enabled: true (Firestore). The emulators' REST APIs with the
// "owner" token do the same, skipping the security rules.
export async function addEveryGoogleUserAsHost() {
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-guestlight/accounts:batchGet?maxResults=100', {
    headers: { Authorization: 'Bearer owner' },
  });
  const { users = [] } = (await res.json()) as { users?: { localId: string; providerUserInfo?: { providerId: string }[] }[] };
  const google = users.filter((u) => u.providerUserInfo?.some((p) => p.providerId === 'google.com'));
  expect(google.length).toBeGreaterThan(0);
  for (const user of google) {
    const put = await fetch(`http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents/hosts/${user.localId}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { enabled: { booleanValue: true } } }),
    });
    expect(put.ok).toBe(true);
  }
}

// Clicks `trigger`, which opens the Auth emulator's fake Google page, and signs in there.
// The first time it makes a new account; later it picks the one that exists (the same host).
export async function signInWithFakeGoogle(page: Page, trigger: () => Promise<void>) {
  const popupOpened = page.waitForEvent('popup');
  await trigger();
  const popup = await popupOpened;
  await popup.waitForLoadState();
  const existing = popup.locator('.mdc-list-item, li').filter({ hasText: /@/ }).first();
  if (await existing.count()) {
    await existing.click();
  } else {
    await popup.getByText('Add new account').click();
    await popup.locator('#autogen-button').click();
    await popup.locator('#sign-in').click();
  }
}

export interface Window {
  context: BrowserContext;
  page: Page;
}

export async function openWindow(browser: Browser, baseURL: string, kind: 'tv' | 'phone'): Promise<Window> {
  const options = kind === 'tv' ? { viewport: { width: 1920, height: 1080 } } : devices['Pixel 7'];
  const context = await browser.newContext({ ...options, baseURL });
  return { context, page: await context.newPage() };
}

// The player the app created, reached through the e2e-only hook.
export const player = (page: Page) => ({
  // The song played to its end.
  end: () =>
    page.evaluate(() => {
      const p = window.__guestlightPlayer!;
      p.position = 1_000_000;
      p.emit.ended();
    }),
  // An ad finished: YouTube says "ended" early, then the song itself starts.
  adEnds: () =>
    page.evaluate(() => {
      const p = window.__guestlightPlayer!;
      p.position = 15;
      p.emit.ended();
      setTimeout(() => p.emit.playing(), 500);
    }),
  state: () => page.evaluate(() => window.__guestlightPlayer!.state),
  lastLoaded: () => page.evaluate(() => window.__guestlightPlayer!.loads.at(-1)),
  loads: () => page.evaluate(() => window.__guestlightPlayer!.loads.map((l) => l.videoId)),
});

export async function joinParty(page: Page, joinPath: string, name: string) {
  await page.goto(joinPath);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Find' })).toBeVisible();
}

export async function addSongs(page: Page, ...titles: string[]) {
  await page.getByRole('tab', { name: 'Find' }).click();
  for (const title of titles) {
    await page.getByRole('button', { name: `Add ${title}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `${title} added`, exact: true })).toBeVisible();
  }
}
