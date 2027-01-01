// Studio's publish path against the Auth and Firestore emulators: a host edits and publishes,
// guests load the result, and only what changed is rewritten.
import { deleteApp } from 'firebase/app';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, writeBatch } from 'firebase/firestore';
import { createFirebaseAuth } from '../src/adapters/firebase-auth';
import { EMULATOR_CONFIG, createFirebase, type FirebaseHandles } from '../src/adapters/firebase-app';
import { createFirestoreLibrary } from '../src/adapters/firestore-library';
import { createFirestoreLibraryWriter } from '../src/adapters/firestore-library-writer';
import { createMemoryLibraryCache } from '../src/adapters/library-cache';
import { createStaticLibrary } from '../src/adapters/static-library';
import { normalizeArtist } from '../src/core/library';
import { updateSong, type LibraryData } from '../src/core/libraryEdit';
import type { Song } from '../src/core/model';
import { LibraryChangedError } from '../src/ports/LibraryWriter';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 22);

const opened: FirebaseHandles[] = [];
let appCount = 0;
function client() {
  const fb = createFirebase(EMULATOR_CONFIG, { name: `writer-client-${++appCount}`, emulators: true, persistence: 'memory' });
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
  const token = JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true });
  await signInWithCredential(host.fb.auth, GoogleAuthProvider.credential(token));
  const uid = host.auth.current()!.uid;
  if (listed) await allowHost(uid);
  return { ...host, uid, writer: createFirestoreLibraryWriter(host.fb.db) };
}

const song = (n: number, title = `Song ${n}`, extra: Partial<Song> = {}): Song => ({
  id: `s${String(n).padStart(10, '0')}`, title, artist: 'Someone', artistKey: normalizeArtist('Someone'), language: 'English',
  genres: ['Pop'], durationSec: 200, channel: 'Karaoke Co', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: NOW, ...extra,
});
const many = (count: number): Song[] => Array.from({ length: count }, (_, i) => song(i));

const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents';
async function ownerGet(path: string) {
  const res = await fetch(`${DOCS}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return res.ok ? ((await res.json()) as { updateTime: string; fields: Record<string, unknown> }) : null;
}

async function wipeEmulators() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-guestlight/databases/(default)/documents', { method: 'DELETE' });
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-guestlight/accounts', { method: 'DELETE' });
}

beforeEach(wipeEmulators);
afterEach(async () => {
  await Promise.all(opened.splice(0).map((fb) => deleteApp(fb.app).catch(() => {})));
});

async function guestLoad(hostUid: string) {
  const guest = client();
  await guest.auth.signInGuest();
  const store = createFirestoreLibrary({
    db: guest.fb.db,
    cache: createMemoryLibraryCache(),
    fallback: createStaticLibrary({ version: 0, songs: [], lists: [] }, () => NOW),
    now: () => NOW,
  });
  return store.load(hostUid);
}

describe('reading what is stored', () => {
  it('gives an empty version 0 library to a host who has published nothing', async () => {
    const host = await signInAsHost();
    expect(await host.writer.read(host.uid)).toEqual({ version: 0, songs: [], lists: [] });
  });

  it('gives back the songs that are past the 30-day limit too, so Studio can refresh them', async () => {
    const host = await signInAsHost();
    const old = song(1, 'Old', { refreshedAt: NOW - 40 * DAY });
    await host.writer.publish(host.uid, { songs: [old, song(2)], lists: [] }, 0);
    const stored = await host.writer.read(host.uid);
    expect(stored.songs.map((s) => s.title)).toEqual(['Old', 'Song 2']);
    expect((await guestLoad(host.uid)).songs.map((s) => s.title)).toEqual(['Song 2']); // guests do not see it
  });
});

describe('publishing', () => {
  it('writes the library as version 1 and a guest can load it', async () => {
    const host = await signInAsHost();
    const lists = [{ id: 'l1', name: 'Mix', songIds: [song(1).id] }];
    expect(await host.writer.publish(host.uid, { songs: [song(1), song(2)], lists }, 0)).toEqual({ version: 1 });
    const loaded = await guestLoad(host.uid);
    expect(loaded.version).toBe(1);
    expect(loaded.songs).toHaveLength(2);
    expect(loaded.lists).toEqual(lists);
  });

  it('raises the version on every publish, and guests get the new songs', async () => {
    const host = await signInAsHost();
    await host.writer.publish(host.uid, { songs: [song(1)], lists: [] }, 0);
    const second = await host.writer.publish(host.uid, { songs: [song(1), song(2)], lists: [] }, 1);
    expect(second.version).toBe(2);
    const loaded = await guestLoad(host.uid);
    expect(loaded.version).toBe(2);
    expect(loaded.songs).toHaveLength(2);
  });

  it('refuses to overwrite a newer library that was published elsewhere, and writes nothing', async () => {
    const host = await signInAsHost();
    await host.writer.publish(host.uid, { songs: [song(1)], lists: [] }, 0);
    await host.writer.publish(host.uid, { songs: [song(1), song(2)], lists: [] }, 1); // another tab got there first
    await expect(host.writer.publish(host.uid, { songs: [song(9)], lists: [] }, 1)).rejects.toBeInstanceOf(LibraryChangedError);
    const stored = await host.writer.read(host.uid);
    expect(stored.version).toBe(2);
    expect(stored.songs.map((s) => s.id)).toEqual([song(1).id, song(2).id]);
  });

  it('refuses a first publish when a library already exists', async () => {
    const host = await signInAsHost();
    await host.writer.publish(host.uid, { songs: [song(1)], lists: [] }, 0);
    await expect(host.writer.publish(host.uid, { songs: [], lists: [] }, 0)).rejects.toBeInstanceOf(LibraryChangedError);
  });

  it('rewrites only the chunk that changed', async () => {
    const host = await signInAsHost();
    const library: LibraryData = { songs: many(1_100), lists: [] }; // 3 chunks
    await host.writer.publish(host.uid, library, 0);
    const before = await Promise.all([0, 1, 2].map((n) => ownerGet(`libraries/${host.uid}/chunks/${n}`)));

    const edited = updateSong(library, song(5).id, { title: 'Renamed' });
    if (!edited.ok) throw new Error('edit refused');
    await host.writer.publish(host.uid, edited.library, 1);
    const after = await Promise.all([0, 1, 2].map((n) => ownerGet(`libraries/${host.uid}/chunks/${n}`)));

    expect(after[0]!.updateTime).not.toBe(before[0]!.updateTime); // song 5 lives in chunk 0
    expect(after[1]!.updateTime).toBe(before[1]!.updateTime);
    expect(after[2]!.updateTime).toBe(before[2]!.updateTime);
    expect((await host.writer.read(host.uid)).songs[5]!.title).toBe('Renamed');
  });

  it('deletes chunks that are no longer needed when the library shrinks', async () => {
    const host = await signInAsHost();
    await host.writer.publish(host.uid, { songs: many(1_100), lists: [] }, 0);
    await host.writer.publish(host.uid, { songs: many(400), lists: [] }, 1);
    expect(await ownerGet(`libraries/${host.uid}/chunks/0`)).not.toBeNull();
    expect(await ownerGet(`libraries/${host.uid}/chunks/1`)).toBeNull();
    expect(await ownerGet(`libraries/${host.uid}/chunks/2`)).toBeNull();
    expect((await host.writer.read(host.uid)).songs).toHaveLength(400);
  });

  it('stores each singer once, in documents guests can read', async () => {
    const host = await signInAsHost();
    const theirs = { country: 'Japan' };
    await host.writer.publish(host.uid, { songs: [song(1, 'One', theirs), song(2, 'Two', theirs)], lists: [] }, 0);
    const stored = await ownerGet(`libraries/${host.uid}/chunks/0`);
    expect(JSON.stringify(stored!.fields)).not.toContain('Japan');
    expect(await ownerGet(`libraries/${host.uid}/chunks/artists-0`)).not.toBeNull();
    const loaded = await guestLoad(host.uid);
    expect(loaded.artists).toEqual([{ id: 'someone', name: 'Someone', country: 'Japan' }]);
    expect(loaded.songs.map((s) => [s.artist, s.country])).toEqual([['Someone', 'Japan'], ['Someone', 'Japan']]);

    await host.writer.publish(host.uid, { songs: [], lists: [] }, 1);
    expect(await ownerGet(`libraries/${host.uid}/chunks/artists-0`)).toBeNull();
  });

  it('says when what is stored is in the old format, until it is published again', async () => {
    const host = await signInAsHost();
    const batch = writeBatch(host.fb.db);
    batch.set(doc(host.fb.db, 'libraries', host.uid), { version: 1, chunkCount: 1, songCount: 1, lists: [] });
    batch.set(doc(host.fb.db, 'libraries', host.uid, 'chunks', '0'), { songs: [song(1)] });
    await batch.commit();
    const old = await host.writer.read(host.uid);
    expect(old.outdated).toBe(true);
    await host.writer.publish(host.uid, old, 1);
    expect((await host.writer.read(host.uid)).outdated).toBeUndefined();
  });

  it('publishes an empty library, clearing every chunk', async () => {
    const host = await signInAsHost();
    await host.writer.publish(host.uid, { songs: many(3), lists: [] }, 0);
    await host.writer.publish(host.uid, { songs: [], lists: [] }, 1);
    expect(await host.writer.read(host.uid)).toEqual({ version: 2, songs: [], artists: [], lists: [] });
    expect(await ownerGet(`libraries/${host.uid}/chunks/0`)).toBeNull();
  });

  it('stores songs with cleared optional fields (no undefined reaches Firestore)', async () => {
    const host = await signInAsHost();
    const withHole = { ...song(1), country: undefined } as unknown as Song;
    await host.writer.publish(host.uid, { songs: [withHole], lists: [] }, 0);
    expect('country' in (await host.writer.read(host.uid)).songs[0]!).toBe(false);
  });
});

describe('who may publish', () => {
  it('refuses a Google account that is not on the list of hosts', async () => {
    const eve = await signInAsHost('eve', false);
    await expect(eve.writer.publish(eve.uid, { songs: [song(1)], lists: [] }, 0)).rejects.toThrow();
    expect(await ownerGet(`libraries/${eve.uid}`)).toBeNull();
  });

  it("refuses a host publishing into someone else's library", async () => {
    const sam = await signInAsHost('sam');
    const ann = await signInAsHost('ann');
    await expect(ann.writer.publish(sam.uid, { songs: [song(1)], lists: [] }, 0)).rejects.toThrow();
    expect(await ownerGet(`libraries/${sam.uid}`)).toBeNull();
  });

  it('refuses a guest', async () => {
    const host = await signInAsHost();
    const guest = client();
    const user = await guest.auth.signInGuest();
    const writer = createFirestoreLibraryWriter(guest.fb.db);
    await expect(writer.publish(user.uid, { songs: [song(1)], lists: [] }, 0)).rejects.toThrow();
    await expect(writer.publish(host.uid, { songs: [song(1)], lists: [] }, 0)).rejects.toThrow();
  });
});
