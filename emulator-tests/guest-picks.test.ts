// The host's inbox of sung link songs against the Auth and Firestore emulators: Stage records
// them, Studio lists and dismisses them, and nobody else can see them.
import { deleteApp } from 'firebase/app';
import { GoogleAuthProvider, signInAnonymously, signInWithCredential } from 'firebase/auth';
import { createFirebaseAuth } from '../src/adapters/firebase-auth';
import { EMULATOR_CONFIG, createFirebase, type FirebaseHandles } from '../src/adapters/firebase-app';
import { createFirestoreGuestPicks } from '../src/adapters/firestore-guest-picks';
import type { GuestPick } from '../src/core/linkSongs';

const opened: FirebaseHandles[] = [];
let appCount = 0;
function client() {
  const fb = createFirebase(EMULATOR_CONFIG, { name: `picks-client-${++appCount}`, emulators: true, persistence: 'memory' });
  opened.push(fb);
  return { fb, auth: createFirebaseAuth(fb.auth) };
}

async function allowHost(uid: string) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents/hosts/${uid}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { enabled: { booleanValue: true } } }),
  });
  if (!res.ok) throw new Error(`could not add the host: ${res.status}`);
}

async function signInAsHost(sub = 'host-1', listed = true) {
  const host = client();
  await signInWithCredential(host.fb.auth, GoogleAuthProvider.credential(JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true })));
  const uid = host.auth.current()!.uid;
  if (listed) await allowHost(uid);
  return { ...host, uid, picks: createFirestoreGuestPicks(host.fb.db) };
}

async function signInAsGuest() {
  const guest = client();
  await signInAnonymously(guest.fb.auth);
  return { ...guest, picks: createFirestoreGuestPicks(guest.fb.db) };
}

const pick = (id: string, sungAt: number, extra: Partial<GuestPick> = {}): GuestPick => ({ id, title: `Song ${id}`, channel: 'Chan', durationSec: 200, sungAt, times: 1, ...extra });
const A = 'aaaaaaaaaaa';
const B = 'bbbbbbbbbbb';
const C = 'ccccccccccc';

async function wipeEmulators() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-guestlight/databases/(default)/documents', { method: 'DELETE' });
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-guestlight/accounts', { method: 'DELETE' });
}

beforeEach(wipeEmulators);
afterEach(async () => {
  await Promise.all(opened.splice(0).map((fb) => deleteApp(fb.app)));
});

describe('guest picks', () => {
  it('has none until a link song is sung', async () => {
    const host = await signInAsHost();
    expect(await host.picks.list(host.uid)).toEqual([]);
  });

  it('keeps a recorded pick, and lists the latest first', async () => {
    const host = await signInAsHost();
    await host.picks.record(host.uid, pick(A, 1_000));
    await host.picks.record(host.uid, pick(B, 3_000, { durationSec: undefined }));
    await host.picks.record(host.uid, pick(C, 2_000));
    const listed = await host.picks.list(host.uid);
    expect(listed.map((p) => p.id)).toEqual([B, C, A]);
    expect(Object.keys(listed[0]!)).not.toContain('durationSec');
    expect(listed[2]).toEqual(pick(A, 1_000));
  });

  it('counts a song sung again as one pick, sung twice', async () => {
    const host = await signInAsHost();
    await host.picks.record(host.uid, pick(A, 1_000));
    await host.picks.record(host.uid, pick(A, 9_000));
    expect(await host.picks.list(host.uid)).toEqual([{ ...pick(A, 9_000), times: 2 }]);
  });

  it('removes a pick that is dismissed, and only that one', async () => {
    const host = await signInAsHost();
    await host.picks.record(host.uid, pick(A, 1_000));
    await host.picks.record(host.uid, pick(B, 2_000));
    await host.picks.dismiss(host.uid, A);
    expect((await host.picks.list(host.uid)).map((p) => p.id)).toEqual([B]);
  });

  it('removes the picks last sung before a given time', async () => {
    const host = await signInAsHost();
    await host.picks.record(host.uid, pick(A, 1_000));
    await host.picks.record(host.uid, pick(B, 5_000));
    await host.picks.removeOlderThan(host.uid, 5_000);
    expect((await host.picks.list(host.uid)).map((p) => p.id)).toEqual([B]);
  });

  it('keeps each host\'s picks to themselves', async () => {
    const ann = await signInAsHost('ann');
    const sam = await signInAsHost('sam');
    await ann.picks.record(ann.uid, pick(A, 1_000));
    expect(await sam.picks.list(sam.uid)).toEqual([]);
    await expect(sam.picks.list(ann.uid)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(sam.picks.record(ann.uid, pick(B, 2_000))).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('shows a guest nothing and lets them save nothing', async () => {
    const host = await signInAsHost();
    await host.picks.record(host.uid, pick(A, 1_000));
    const guest = await signInAsGuest();
    await expect(guest.picks.list(host.uid)).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(guest.picks.record(host.uid, pick(B, 2_000))).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(guest.picks.dismiss(host.uid, A)).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses a host who is not on the list', async () => {
    const eve = await signInAsHost('eve', false);
    await expect(eve.picks.record(eve.uid, pick(A, 1_000))).rejects.toMatchObject({ code: 'permission-denied' });
  });
});
