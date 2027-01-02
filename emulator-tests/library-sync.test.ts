// The library adapter against the Auth and Firestore emulators: a host publishes a library and
// guests and Stage load it, with a cache between visits.
import { deleteApp } from 'firebase/app';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { disableNetwork, doc, writeBatch } from 'firebase/firestore';
import { createFirebaseAuth } from '../src/adapters/firebase-auth';
import { EMULATOR_CONFIG, createFirebase, type FirebaseHandles } from '../src/adapters/firebase-app';
import { createFirestoreLibrary } from '../src/adapters/firestore-library';
import { createMemoryLibraryCache } from '../src/adapters/library-cache';
import { createStaticLibrary } from '../src/adapters/static-library';
import { packLibrary } from '../src/core/libraryChunks';
import type { Song, SongList } from '../src/core/model';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 22);

const opened: FirebaseHandles[] = [];
let appCount = 0;
function client() {
  const fb = createFirebase(EMULATOR_CONFIG, { name: `lib-client-${++appCount}`, emulators: true, persistence: 'memory' });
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

async function signInAsHost() {
  const host = client();
  const token = JSON.stringify({ sub: 'host-1', email: 'host-1@example.com', email_verified: true });
  await signInWithCredential(host.fb.auth, GoogleAuthProvider.credential(token));
  const uid = host.auth.current()!.uid;
  await allowHost(uid);
  return { ...host, uid };
}

const song = (id: string, title = id, ageDays = 1): Song => ({
  id: id.padEnd(11, 'x'), title, artist: 'Someone', artistKey: 'someone', language: 'English', genres: ['Pop'],
  durationSec: 200, channel: 'Karaoke Co', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: NOW - ageDays * DAY,
});

// What Studio will do in 5b: write the index and every chunk in one batch.
async function publish(host: Awaited<ReturnType<typeof signInAsHost>>, songs: Song[], lists: SongList[], version: number) {
  const { index, chunks, artistChunks } = packLibrary(songs, lists, version);
  const batch = writeBatch(host.fb.db);
  batch.set(doc(host.fb.db, 'libraries', host.uid), index);
  chunks.forEach((c, n) => batch.set(doc(host.fb.db, 'libraries', host.uid, 'chunks', String(n)), c));
  artistChunks.forEach((c, n) => batch.set(doc(host.fb.db, 'libraries', host.uid, 'chunks', `artists-${n}`), c));
  await batch.commit();
}

async function ownerDeletesChunk(hostUid: string, n: number) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents/libraries/${hostUid}/chunks/${n}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer owner' },
  });
  if (!res.ok) throw new Error(`could not delete the chunk: ${res.status}`);
}

const STARTER = { version: 0, songs: [song('starterSong', 'Starter')], lists: [] as SongList[] };
const titles = (lib: { songs: Song[] }) => lib.songs.map((s) => s.title);

async function guestLibrary(options: { cache?: ReturnType<typeof createMemoryLibraryCache>; signedIn?: boolean; now?: number } = {}) {
  const guest = client();
  if (options.signedIn !== false) await guest.auth.signInGuest();
  const cache = options.cache ?? createMemoryLibraryCache();
  const store = createFirestoreLibrary({
    db: guest.fb.db,
    cache,
    fallback: createStaticLibrary(STARTER, () => NOW),
    now: () => options.now ?? NOW,
  });
  return { guest, cache, store };
}

async function wipeEmulators() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-guestlight/databases/(default)/documents', { method: 'DELETE' });
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-guestlight/accounts', { method: 'DELETE' });
}

beforeEach(wipeEmulators);
afterEach(async () => {
  await Promise.all(opened.splice(0).map((fb) => deleteApp(fb.app).catch(() => {})));
});

describe('loading a library', () => {
  it('gives a guest the host\'s songs and lists', async () => {
    const host = await signInAsHost();
    const lists = [{ id: 'l1', name: 'Favorites', songIds: [song('a').id] }];
    await publish(host, [song('a', 'Alpha'), song('b', 'Bravo')], lists, 1);
    const { store } = await guestLibrary();
    const lib = await store.load(host.uid);
    expect(lib.version).toBe(1);
    expect(titles(lib)).toEqual(['Alpha', 'Bravo']);
    expect(lib.lists).toEqual(lists);
  });

  it('reads every chunk of a library that spans several', async () => {
    const host = await signInAsHost();
    const many = Array.from({ length: 1_100 }, (_, i) => song(`s${String(i).padStart(8, '0')}`, `Song ${i}`));
    await publish(host, many, [], 1);
    const lib = await (await guestLibrary()).store.load(host.uid);
    expect(lib.songs).toHaveLength(1_100);
    expect(lib.songs[1_099]!.title).toBe('Song 1099');
  });

  it('reads a library published before singers had their own documents', async () => {
    const host = await signInAsHost();
    const batch = writeBatch(host.fb.db);
    batch.set(doc(host.fb.db, 'libraries', host.uid), { version: 1, chunkCount: 1, songCount: 1, lists: [] });
    batch.set(doc(host.fb.db, 'libraries', host.uid, 'chunks', '0'), { songs: [song('a', 'Alpha')] });
    await batch.commit();
    const lib = await (await guestLibrary()).store.load(host.uid);
    expect(lib.songs[0]).toMatchObject({ title: 'Alpha', artist: 'Someone', artistIds: ['someone'] });
    expect(lib.artists).toEqual([{ id: 'someone', name: 'Someone' }]);
  });

  it('uses the bundled starter songs while the host has no library yet', async () => {
    const host = await signInAsHost(); // listed, but has published nothing
    const lib = await (await guestLibrary()).store.load(host.uid);
    expect(titles(lib)).toEqual(['Starter']);
  });

  it('uses the starter songs when the library cannot be read at all (rules not deployed, or signed out)', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    const lib = await (await guestLibrary({ signedIn: false })).store.load(host.uid);
    expect(titles(lib)).toEqual(['Starter']);
  });

  it('leaves out songs whose YouTube data is older than 30 days', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Fresh', 3), song('b', 'Old', 31)], [], 1);
    const lib = await (await guestLibrary()).store.load(host.uid);
    expect(titles(lib)).toEqual(['Fresh']);
  });
});

describe('the cache between visits', () => {
  it('does not read the chunks again while the version is the same', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    const { store } = await guestLibrary();
    expect(titles(await store.load(host.uid))).toEqual(['Alpha']);

    // Take the chunk away. A second visit at the same version must not need it.
    await ownerDeletesChunk(host.uid, 0);
    expect(titles(await store.load(host.uid))).toEqual(['Alpha']);
  });

  it('reads the library again when the host publishes a new version', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    const { store } = await guestLibrary();
    await store.load(host.uid);

    await publish(host, [song('a', 'Alpha, renamed'), song('c', 'Charlie')], [], 2);
    const lib = await store.load(host.uid);
    expect(lib.version).toBe(2);
    expect(titles(lib)).toEqual(['Alpha, renamed', 'Charlie']);
  });

  it('shows the cached songs when Firestore cannot be reached', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    const cache = createMemoryLibraryCache();
    await (await guestLibrary({ cache })).store.load(host.uid); // a first visit, online

    const later = await guestLibrary({ cache }); // a later visit
    await disableNetwork(later.guest.fb.db); // the phone has no signal
    expect(titles(await later.store.load(host.uid))).toEqual(['Alpha']);
  });

  it('says so when there is no signal and nothing cached', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    const fresh = await guestLibrary();
    await disableNetwork(fresh.guest.fb.db);
    await expect(fresh.store.load(host.uid)).rejects.toThrow();
  });

  it('deletes songs past 30 days from the copy kept on the device', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha'), song('b', 'Bravo', 31)], [], 1);
    const cache = createMemoryLibraryCache();
    await (await guestLibrary({ cache })).store.load(host.uid);
    expect(titles((await cache.get(host.uid))!)).toEqual(['Alpha']);

    // Later the same copy has aged, and is read again without a new version.
    await (await guestLibrary({ cache, now: NOW + 40 * DAY })).store.load(host.uid);
    expect((await cache.get(host.uid))!.songs).toEqual([]);
  });

  it('falls back to the cached copy if a chunk is missing, rather than showing half a library', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    const cache = createMemoryLibraryCache();
    await (await guestLibrary({ cache })).store.load(host.uid);

    await publish(host, [song('a', 'Alpha'), song('b', 'Bravo')], [], 2);
    await ownerDeletesChunk(host.uid, 0); // version 2 is announced but its chunk is gone
    const lib = await (await guestLibrary({ cache })).store.load(host.uid);
    expect(lib.version).toBe(1);
    expect(titles(lib)).toEqual(['Alpha']);
  });

  it('errors on an incomplete library when there is no cached copy', async () => {
    const host = await signInAsHost();
    await publish(host, [song('a', 'Alpha')], [], 1);
    await ownerDeletesChunk(host.uid, 0);
    await expect((await guestLibrary()).store.load(host.uid)).rejects.toThrow(/incomplete/);
  });
});
