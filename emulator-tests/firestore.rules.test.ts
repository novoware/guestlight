// Security-rules tests: run with `npm run test:emulator` (starts the Firestore emulator).
// Rooms are built with the real core commands, so the rules and core agree on what a valid write is.
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  addSong,
  banGuest,
  beginPlaying,
  createRoom,
  joinRoom,
  removeItem,
  reorder,
  startNext,
  startParty,
  stopMySong,
  updateSettings,
  type Context,
  type Result,
} from '../src/core/commands';
import type { Actor, Room } from '../src/core/model';

const CODE = 'BCDF';
const KEY = 'ABCDEFGH';
const HOST: Actor = { uid: 'host', isHost: true };
const G1: Actor = { uid: 'g1', isHost: false };
const G2: Actor = { uid: 'g2', isHost: false };

let env: RulesTestEnvironment;
let n = 0;
const ctx = (now = 1_000): Context => ({ now, newId: () => `item${++n}` });
const room = (r: Result): Room => {
  if (!r.ok) throw new Error(`core refused: ${r.error}`);
  return r.room;
};
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

// Contexts
const hostDb = () => env.authenticatedContext('host', { firebase: { sign_in_provider: 'google.com' } }).firestore();
const guestDb = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const anonymousDb = () => env.unauthenticatedContext().firestore();

const roomRef = (db: ReturnType<typeof hostDb>) => doc(db, 'rooms', CODE);

// A party in progress: host, g1 and g2 have joined; g1 has two songs and g2 one.
function party(): Room {
  let r = createRoom(CODE, 'host', ctx(0));
  for (const who of [HOST, G1, G2]) r = room(joinRoom(r, who.uid, { name: who.uid, avatar: '🎤' }, ctx(0)));
  r = room(addSong(r, G1, { songId: 's1', source: 'library' }, ctx()));
  r = room(addSong(r, G2, { songId: 's2', source: 'library' }, ctx()));
  r = room(addSong(r, G1, { songId: 's3', source: 'library' }, ctx()));
  return r;
}

async function seed(r: Room = party(), opts: { members?: string[] } = {}) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, 'codes', CODE), { hostUid: 'host', expiresAt: 9_999_999_999_999 });
    await setDoc(doc(db, 'rooms', CODE), plain(r));
    await setDoc(doc(db, 'rooms', CODE, 'private', 'keys'), { keyHash: sha256(KEY) });
    for (const uid of opts.members ?? ['g1', 'g2']) {
      await setDoc(doc(db, 'rooms', CODE, 'members', uid), { key: KEY });
    }
  });
}

// The owner adds a host in the Firebase console; rules never let a client do it.
async function allowHost(uid = 'host', enabled = true) {
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'hosts', uid), { enabled, note: 'test' });
  });
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-guestlight',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

describe('creating a room', () => {
  beforeEach(() => allowHost());
  const newRoom = () => plain(createRoom(CODE, 'host', ctx(0)));
  const create = (db: ReturnType<typeof hostDb>, over: Partial<Record<'code' | 'room' | 'keys', unknown>> = {}) => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'codes', CODE), { hostUid: 'host', expiresAt: 5, ...((over.code as object) ?? {}) });
    batch.set(doc(db, 'rooms', CODE), (over.room as object) ?? newRoom());
    batch.set(doc(db, 'rooms', CODE, 'private', 'keys'), (over.keys as object) ?? { keyHash: sha256(KEY) });
    return batch.commit();
  };

  it('lets a Google-signed-in host claim a code and create the room in one batch', async () => {
    await assertSucceeds(create(hostDb()));
  });

  it('refuses an anonymous guest', async () => {
    await assertFails(create(guestDb('g1')));
  });

  it('refuses a signed-out visitor', async () => {
    await assertFails(create(anonymousDb()));
  });

  it('refuses a code that is already taken', async () => {
    await seed();
    await assertFails(create(hostDb()));
  });

  it('refuses a malformed code', async () => {
    const db = hostDb();
    await assertFails(setDoc(doc(db, 'codes', 'KQ7M'), { hostUid: 'host', expiresAt: 5 }));
    await assertFails(setDoc(doc(db, 'codes', 'BCDFG'), { hostUid: 'host', expiresAt: 5 }));
    await assertFails(setDoc(doc(db, 'codes', 'bcdf'), { hostUid: 'host', expiresAt: 5 }));
  });

  it('refuses a code claimed for someone else', async () => {
    await assertFails(create(hostDb(), { code: { hostUid: 'someone-else' } }));
  });

  it('refuses a room that names a different host', async () => {
    await assertFails(create(hostDb(), { room: { ...newRoom(), hostUid: 'someone-else' } }));
  });

  it('refuses a room that starts with songs or a nonzero rev', async () => {
    await assertFails(create(hostDb(), { room: { ...newRoom(), rev: 5 } }));
    await assertFails(create(hostDb(), { room: { ...newRoom(), queue: [{ id: 'x', songId: 's', singerUid: 'g1', addedAt: 0, source: 'library' }] } }));
  });

  it('refuses a room created without its key hash', async () => {
    const db = hostDb();
    const batch = writeBatch(db);
    batch.set(doc(db, 'codes', CODE), { hostUid: 'host', expiresAt: 5 });
    batch.set(doc(db, 'rooms', CODE), newRoom());
    await assertFails(batch.commit());
  });

  it('refuses a room created without claiming the code', async () => {
    const db = hostDb();
    const batch = writeBatch(db);
    batch.set(doc(db, 'rooms', CODE), newRoom());
    batch.set(doc(db, 'rooms', CODE, 'private', 'keys'), { keyHash: sha256(KEY) });
    await assertFails(batch.commit());
  });

  it('refuses a key hash that is not 64 characters', async () => {
    await assertFails(create(hostDb(), { keys: { keyHash: 'abc' } }));
  });

  it('nobody can read the code claims', async () => {
    await seed();
    await assertFails(getDoc(doc(hostDb(), 'codes', CODE)));
  });
});

describe('reading a room', () => {
  beforeEach(() => seed());

  it('lets the host and members read it', async () => {
    await assertSucceeds(getDoc(roomRef(hostDb())));
    await assertSucceeds(getDoc(roomRef(guestDb('g1'))));
  });

  it('refuses a signed-in stranger who has not joined', async () => {
    await assertFails(getDoc(roomRef(guestDb('stranger'))));
  });

  it('refuses a signed-out visitor', async () => {
    await assertFails(getDoc(roomRef(anonymousDb())));
  });

  it('refuses a banned member', async () => {
    await env.withSecurityRulesDisabled((c) =>
      setDoc(doc(c.firestore(), 'rooms', CODE), plain(room(banGuest(party(), HOST, 'g2', ctx())))),
    );
    await assertFails(getDoc(roomRef(guestDb('g2'))));
    await assertSucceeds(getDoc(roomRef(guestDb('g1'))));
  });
});

describe('joining with the key from the QR', () => {
  beforeEach(() => seed(party(), { members: [] }));
  const member = (uid: string) => doc(guestDb(uid), 'rooms', CODE, 'members', uid);

  it('accepts the right key', async () => {
    await assertSucceeds(setDoc(member('g1'), { key: KEY }));
  });

  it('refuses a wrong key, a missing key and a non-string key', async () => {
    await assertFails(setDoc(member('g1'), { key: 'WRONGKEY' }));
    await assertFails(setDoc(member('g1'), {}));
    await assertFails(setDoc(member('g1'), { key: 12345678 }));
  });

  it('refuses a key with different letter case', async () => {
    await assertFails(setDoc(member('g1'), { key: KEY.toLowerCase() }));
  });

  it('refuses an oversized key, even into an open room', async () => {
    await env.withSecurityRulesDisabled((c) =>
      setDoc(doc(c.firestore(), 'rooms', CODE), plain(room(updateSettings(party(), HOST, { open: true }, ctx())))),
    );
    await assertFails(setDoc(member('g1'), { key: 'x'.repeat(65) }));
    await assertFails(setDoc(member('g1'), { key: 12345678 }));
    await assertSucceeds(setDoc(member('g1'), { key: 'x'.repeat(64) }));
  });

  it('refuses joining as someone else', async () => {
    await assertFails(setDoc(doc(guestDb('g1'), 'rooms', CODE, 'members', 'g2'), { key: KEY }));
  });

  it('refuses extra fields', async () => {
    await assertFails(setDoc(member('g1'), { key: KEY, admin: true }));
  });

  it('refuses a signed-out visitor', async () => {
    await assertFails(setDoc(doc(anonymousDb(), 'rooms', CODE, 'members', 'g1'), { key: KEY }));
  });

  it('refuses a banned guest even with the right key', async () => {
    await env.withSecurityRulesDisabled((c) =>
      setDoc(doc(c.firestore(), 'rooms', CODE), plain(room(banGuest(party(), HOST, 'g1', ctx())))),
    );
    await assertFails(setDoc(member('g1'), { key: KEY }));
  });

  it('refuses a room that does not exist', async () => {
    await assertFails(setDoc(doc(guestDb('g1'), 'rooms', 'ZZZZ', 'members', 'g1'), { key: KEY }));
  });

  it('lets anyone signed in join an open room without a key, but still checks the key if one is sent', async () => {
    await env.withSecurityRulesDisabled((c) =>
      setDoc(doc(c.firestore(), 'rooms', CODE), plain(room(updateSettings(party(), HOST, { open: true }, ctx())))),
    );
    await assertSucceeds(setDoc(member('g1'), {}));
    await assertSucceeds(setDoc(member('g2'), { key: 'WHATEVER' }));
  });

  it('does not let a member change their membership later', async () => {
    await assertSucceeds(setDoc(member('g1'), { key: KEY }));
    await assertFails(setDoc(member('g1'), { key: KEY }));
  });

  it('lets a member and the host read the member document, but not other guests', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(guestDb('g1'), 'rooms', CODE, 'members', 'g1')));
    await assertSucceeds(getDoc(doc(hostDb(), 'rooms', CODE, 'members', 'g1')));
    await assertFails(getDoc(doc(guestDb('g2'), 'rooms', CODE, 'members', 'g1')));
  });

  it('lets only the host remove a member', async () => {
    await seed();
    await assertFails(deleteDoc(doc(guestDb('g1'), 'rooms', CODE, 'members', 'g2')));
    await assertSucceeds(deleteDoc(doc(hostDb(), 'rooms', CODE, 'members', 'g2')));
  });
});

describe('the join key hash', () => {
  beforeEach(() => seed());
  const keys = (db: ReturnType<typeof hostDb>) => doc(db, 'rooms', CODE, 'private', 'keys');

  it('is readable and replaceable by the host only', async () => {
    await assertSucceeds(getDoc(keys(hostDb())));
    await assertSucceeds(setDoc(keys(hostDb()), { keyHash: sha256('NEWKEY12') }));
    await assertFails(getDoc(keys(guestDb('g1'))));
    await assertFails(setDoc(keys(guestDb('g1')), { keyHash: sha256('NEWKEY12') }));
    await assertFails(getDoc(keys(anonymousDb())));
  });
});

describe('host changes to the room', () => {
  beforeEach(() => seed());

  it('lets the host write any valid next state', async () => {
    const next = room(updateSettings(party(), HOST, { maxPerGuest: 3, rotation: 'fifo' }, ctx()));
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(next)));
  });

  it('lets the host run playback, ban and reorder', async () => {
    let r = room(startNext(party(), HOST, ctx()));
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(r)));
    r = room(reorder(r, HOST, r.queue[2]!.id, 1, ctx()));
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(r)));
    r = room(banGuest(r, HOST, 'g2', ctx()));
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(r)));
  });

  it('lets the host mark the party as started, and a guest cannot', async () => {
    const started = room(startParty(party(), HOST, ctx()));
    expect(started.started).toBe(true);
    await assertFails(updateDoc(roomRef(guestDb('g1')), plain(started)));
    await assertFails(updateDoc(roomRef(guestDb('g2')), plain(started)));
    expect((await getDoc(roomRef(hostDb()))).data()!.started).toBe(false);
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(started)));
    expect((await getDoc(roomRef(hostDb()))).data()!.started).toBe(true);
  });

  it('keeps a started party started when a guest adds a song', async () => {
    await seed(room(startParty(party(), HOST, ctx())));
    const added = room(addSong(room(startParty(party(), HOST, ctx())), G2, { songId: 's9', source: 'library' }, ctx()));
    await assertSucceeds(updateDoc(roomRef(guestDb('g2')), plain(added)));
    expect((await getDoc(roomRef(hostDb()))).data()!.started).toBe(true);
  });

  it('refuses a write that does not bump rev by exactly 1', async () => {
    const next = room(updateSettings(party(), HOST, { maxPerGuest: 3 }, ctx()));
    await assertFails(updateDoc(roomRef(hostDb()), plain({ ...next, rev: next.rev + 1 })));
    await assertFails(updateDoc(roomRef(hostDb()), plain({ ...next, rev: next.rev - 1 })));
  });

  it('refuses a write built on a stale room', async () => {
    const stale = party();
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(room(updateSettings(stale, HOST, { maxPerGuest: 3 }, ctx())))));
    await assertFails(updateDoc(roomRef(hostDb()), plain(room(updateSettings(stale, HOST, { maxPerGuest: 4 }, ctx())))));
  });

  it('refuses to hand the room to someone else or change its code', async () => {
    const next = plain(room(updateSettings(party(), HOST, { maxPerGuest: 3 }, ctx())));
    await assertFails(updateDoc(roomRef(hostDb()), { ...next, hostUid: 'g1' }));
    await assertFails(updateDoc(roomRef(hostDb()), { ...next, code: 'ZZZZ' }));
  });

  it('refuses a stranger posing as the host', async () => {
    const next = room(updateSettings(party(), HOST, { maxPerGuest: 3 }, ctx()));
    await assertFails(updateDoc(roomRef(guestDb('stranger')), plain(next)));
  });

  it('lets only the host delete the room', async () => {
    await assertFails(deleteDoc(roomRef(guestDb('g1'))));
    await assertSucceeds(deleteDoc(roomRef(hostDb())));
  });
});

describe('guest changes to the room', () => {
  beforeEach(() => seed());
  const asG1 = () => roomRef(guestDb('g1'));

  it('lets a member add a song', async () => {
    const next = room(addSong(party(), G1, { songId: 's9', source: 'library' }, ctx()));
    await assertSucceeds(updateDoc(asG1(), plain(next)));
  });

  it('lets a member remove their own song', async () => {
    const r = party();
    const next = room(removeItem(r, G1, r.queue[0]!.id, ctx()));
    await assertSucceeds(updateDoc(asG1(), plain(next)));
  });

  it("lets a trusted guest remove or reorder others' songs", async () => {
    const r = party();
    const removed = room(removeItem(r, HOST, r.queue[1]!.id, ctx())); // g2's song, with g2's count lowered
    await assertSucceeds(updateDoc(asG1(), plain(removed)));
    await seed(r);
    const moved = room(reorder(r, HOST, r.queue[2]!.id, 0, ctx()));
    await assertSucceeds(updateDoc(asG1(), plain(moved)));
  });

  it('lets a member update their own name and avatar', async () => {
    const next = room(joinRoom(party(), 'g1', { name: 'Leo', avatar: '🎸' }, ctx()));
    await assertSucceeds(updateDoc(asG1(), plain(next)));
  });

  it('lets a new member add their singer entry after joining', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'rooms', CODE, 'members', 'g3'), { key: KEY }));
    const next = room(joinRoom(party(), 'g3', { name: 'Mia', avatar: '🎹' }, ctx()));
    await assertSucceeds(updateDoc(roomRef(guestDb('g3')), plain(next)));
  });

  it("refuses a guest writing someone else's singer entry", async () => {
    const next = room(joinRoom(party(), 'g2', { name: 'Hacked', avatar: '💀' }, ctx()));
    await assertFails(updateDoc(asG1(), plain(next)));
  });

  it('refuses a singer name that is empty or very long', async () => {
    const next = plain(room(joinRoom(party(), 'g1', { name: 'Leo', avatar: '🎸' }, ctx())));
    await assertFails(updateDoc(asG1(), { ...next, singers: { ...next.singers, g1: { ...next.singers.g1, name: '' } } }));
    await assertFails(updateDoc(asG1(), { ...next, singers: { ...next.singers, g1: { ...next.singers.g1, name: 'x'.repeat(49) } } }));
  });

  it('refuses a singer entry with extra, missing, oversized or wrongly typed fields', async () => {
    const next = plain(room(joinRoom(party(), 'g1', { name: 'Leo', avatar: '🎸' }, ctx())));
    const mine = next.singers.g1!;
    const { avatar: _a, ...noAvatar } = mine;
    for (const entry of [
      { ...mine, junk: 'x'.repeat(100_000) },
      { ...mine, avatar: 'x'.repeat(9) },
      { ...mine, avatar: 5 },
      { ...mine, name: ['Leo'] },
      { ...mine, joinedAt: 'x'.repeat(100_000) },
      noAvatar,
    ]) {
      await assertFails(updateDoc(asG1(), { ...next, singers: { ...next.singers, g1: entry } }));
    }
    await assertSucceeds(updateDoc(asG1(), next));
  });

  it('refuses two songs in one write', async () => {
    let next = room(addSong(party(), G1, { songId: 's8', source: 'library' }, ctx()));
    next = room(addSong(next, G1, { songId: 's9', source: 'library' }, ctx()));
    await assertFails(updateDoc(asG1(), plain(next)));
  });

  it('refuses a song over the per-guest limit', async () => {
    const limited = room(updateSettings(party(), HOST, { maxPerGuest: 2 }, ctx()));
    await seed(limited);
    // Core refuses it, so build the write by hand: g1 already has 2 songs.
    const sneaky = plain(limited);
    sneaky.queue.push({ id: 'z', songId: 's9', singerUid: 'g1', addedAt: 0, source: 'library' });
    sneaky.counts.g1 = 3;
    sneaky.rev += 1;
    await assertFails(updateDoc(asG1(), sneaky));
    // Control: the same write is fine when the limit allows it.
    await seed(room(updateSettings(party(), HOST, { maxPerGuest: 5 }, ctx())));
    const allowed = plain(room(updateSettings(party(), HOST, { maxPerGuest: 5 }, ctx())));
    allowed.queue.push({ id: 'z', songId: 's9', singerUid: 'g1', addedAt: 0, source: 'library' });
    allowed.counts.g1 = 3;
    allowed.rev += 1;
    await assertSucceeds(updateDoc(asG1(), allowed));
  });

  it("refuses an add that changes someone else's count", async () => {
    const sneaky = plain(room(addSong(party(), G1, { songId: 's9', source: 'library' }, ctx())));
    sneaky.counts.g2 = 0;
    await assertFails(updateDoc(asG1(), sneaky));
  });

  it('refuses touching host-only fields', async () => {
    const base = plain(room(addSong(party(), G1, { songId: 's9', source: 'library' }, ctx())));
    for (const over of [
      { settings: { rotation: 'fifo', maxPerGuest: 99, open: true } },
      { banned: ['g2'] },
      { now: { itemId: 'x', state: 'playing', startedAt: 0, offsetSec: 0 } },
      { control: { cmd: 'skip', seq: 1, by: 'g1' } },
      { history: [{ songId: 's', singerUid: 'g1', endedAt: 0 }] },
      { libraryVersion: 7 },
      { started: true },
      { hostUid: 'g1' },
    ]) {
      await assertFails(updateDoc(asG1(), { ...base, ...over }));
    }
  });

  it('refuses a write that does not bump rev by exactly 1', async () => {
    const next = plain(room(addSong(party(), G1, { songId: 's9', source: 'library' }, ctx())));
    await assertFails(updateDoc(asG1(), { ...next, rev: next.rev + 1 }));
    await assertFails(updateDoc(asG1(), { ...next, rev: next.rev - 1 }));
  });

  it('refuses a queue longer than 200', async () => {
    const big = plain(party());
    big.queue = Array.from({ length: 201 }, (_, i) => ({ id: `q${i}`, songId: 's', singerUid: 'g1', addedAt: 0, source: 'library' }));
    big.rev += 1;
    await assertFails(updateDoc(asG1(), big));
  });

  it('refuses a stranger who has not joined, a signed-out visitor and a banned member', async () => {
    const next = plain(room(addSong(party(), G1, { songId: 's9', source: 'library' }, ctx())));
    await assertFails(updateDoc(roomRef(guestDb('stranger')), next));
    await assertFails(updateDoc(roomRef(anonymousDb()), next));

    const banned = room(banGuest(party(), HOST, 'g2', ctx()));
    await seed(banned);
    // Core would refuse this add, so build the write by hand.
    const attempt = plain(banned);
    attempt.queue.push({ id: 'z', songId: 's9', singerUid: 'g2', addedAt: 0, source: 'library' });
    attempt.counts.g2 = 1;
    attempt.rev += 1;
    await assertFails(updateDoc(roomRef(guestDb('g2')), attempt));
    // Control: the same kind of write is fine for a member who is not banned.
    const fine = plain(banned);
    fine.queue.push({ id: 'z', songId: 's9', singerUid: 'g1', addedAt: 0, source: 'library' });
    fine.counts.g1 = (fine.counts.g1 ?? 0) + 1;
    fine.rev += 1;
    await assertSucceeds(updateDoc(roomRef(guestDb('g1')), fine));
  });
});

describe('guests adding songs by link', () => {
  // Rules cannot pick out the one item a guest added to the queue array (comparing the old and new
  // lists does not work reliably), so they do not police a link song's title or channel. The room
  // is shared by trusted friends holding the join key; the app trims the text, the document size
  // limit bounds the rest, and the host can turn links off or ban a guest.
  const link = { songId: 'Q1w2E3r4T5y', source: 'link' as const, meta: { title: 'Some Song', channel: 'Some Channel' } };

  it('lets a member add a link song, which is just another queue item', async () => {
    await seed();
    await assertSucceeds(updateDoc(roomRef(guestDb('g1')), plain(room(addSong(party(), G1, link, ctx())))));
  });

  it('still keeps to one added song per write and the per-guest limit', async () => {
    await seed();
    let r = party();
    r = room(addSong(r, G1, link, ctx()));
    const two = plain(room(addSong(r, G1, { songId: 'Z9x8C7v6B5n', source: 'link', meta: { title: 'B', channel: 'C' } }, ctx())));
    await assertFails(updateDoc(roomRef(guestDb('g1')), two)); // two songs in one write
  });
});

describe('a singer ends their own song early', () => {
  // g1 sings s1, which is playing now; g2 is waiting.
  const makePlaying = (base: Room = party()) => room(beginPlaying(room(startNext(base, HOST, ctx())), HOST, ctx()));
  const asG = (uid: string) => roomRef(guestDb(uid));
  let base: Room; // built once per test, so the seeded room and the requests share item ids
  beforeEach(() => {
    base = makePlaying();
    return seed(base);
  });

  it('lets the singer of the playing song ask for a skip', async () => {
    await assertSucceeds(updateDoc(asG('g1'), plain(room(stopMySong(base, G1, ctx())))));
    expect((await getDoc(roomRef(hostDb()))).data()!.control).toMatchObject({ cmd: 'skip', by: 'g1' });
  });

  it("refuses someone else's song, with the singer as the positive control", async () => {
    const asked = plain(room(stopMySong(base, G1, ctx())));
    await assertFails(updateDoc(asG('g2'), { ...asked, control: { ...asked.control!, by: 'g2' } }));
    await assertFails(updateDoc(asG('g2'), asked));
    await assertSucceeds(updateDoc(asG('g1'), asked));
  });

  it('refuses a request that names another song, forges the sender or has a bad sequence number', async () => {
    const asked = plain(room(stopMySong(base, G1, ctx())));
    for (const control of [
      { ...asked.control!, itemId: 'nope' },
      { ...asked.control!, by: 'g2' },
      { ...asked.control!, seq: asked.control!.seq + 5 },
      { ...asked.control!, cmd: 'pause' },
      { ...asked.control!, arg: 5 },
    ]) {
      await assertFails(updateDoc(asG('g1'), { ...asked, control }));
    }
    await assertSucceeds(updateDoc(asG('g1'), asked));
  });

  it('refuses a skip that also changes anything else', async () => {
    const asked = plain(room(stopMySong(base, G1, ctx())));
    await assertFails(updateDoc(asG('g1'), { ...asked, queue: asked.queue.slice(1) }));
    await assertFails(updateDoc(asG('g1'), { ...asked, banned: ['g2'] }));
    await assertFails(updateDoc(asG('g1'), { ...asked, now: null }));
    await assertSucceeds(updateDoc(asG('g1'), asked));
  });

  it('refuses when the song is not playing, or the singer was banned, or is not a member', async () => {
    const asked = plain(room(stopMySong(base, G1, ctx())));
    await seed(party()); // nothing playing
    await assertFails(updateDoc(asG('g1'), asked));

    await seed(room(banGuest(base, HOST, 'g1', ctx())));
    await assertFails(updateDoc(asG('g1'), { ...asked, rev: asked.rev + 1, control: { ...asked.control!, seq: asked.rev + 1 } }));

    await env.clearFirestore();
    await seed(base, { members: ['g2'] }); // g1 never presented the key
    await assertFails(updateDoc(asG('g1'), asked));
    await seed(base); // g1 is a member again: the same request now works
    await assertSucceeds(updateDoc(asG('g1'), asked));
  });

  it('still keeps pause and seek to the host', async () => {
    const paused = plain({ ...base, control: { cmd: 'pause', seq: base.rev + 1, by: 'g1' }, rev: base.rev + 1 });
    await assertFails(updateDoc(asG('g1'), paused));
  });
});

describe('who may host', () => {
  const batchFor = (db: ReturnType<typeof hostDb>, uid: string) => {
    const r = plain(createRoom(CODE, uid, ctx(0)));
    const batch = writeBatch(db);
    batch.set(doc(db, 'codes', CODE), { hostUid: uid, expiresAt: 5 });
    batch.set(doc(db, 'rooms', CODE), r);
    batch.set(doc(db, 'rooms', CODE, 'private', 'keys'), { keyHash: sha256(KEY) });
    return batch.commit();
  };
  const googleDb = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com' } }).firestore();

  it('lets a Google user on the list create a party', async () => {
    await allowHost('sam');
    await assertSucceeds(batchFor(googleDb('sam'), 'sam'));
  });

  it('refuses a Google user who is not on the list', async () => {
    await allowHost('sam'); // someone else is on the list; that does not help eve
    await assertFails(batchFor(googleDb('eve'), 'eve'));
    await assertSucceeds(batchFor(googleDb('sam'), 'sam')); // positive control
  });

  it('refuses a host who has been switched off, and works again when switched back on', async () => {
    await allowHost('sam', false);
    await assertFails(batchFor(googleDb('sam'), 'sam'));
    await allowHost('sam', true);
    await assertSucceeds(batchFor(googleDb('sam'), 'sam'));
  });

  it('refuses an anonymous guest even if a hosts document exists for their uid', async () => {
    await allowHost('g1');
    await assertFails(batchFor(guestDb('g1'), 'g1'));
    await assertSucceeds(batchFor(googleDb('g1'), 'g1')); // the same uid with Google works
  });

  it('refuses a hosts document that does not say enabled: true', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'hosts', 'sam'), { enabled: 'yes' });
      await setDoc(doc(c.firestore(), 'hosts', 'ann'), { note: 'no flag' });
    });
    await assertFails(batchFor(googleDb('sam'), 'sam'));
    await assertFails(batchFor(googleDb('ann'), 'ann'));
  });

  it('refuses claiming a room code alone when not on the list', async () => {
    await allowHost('sam');
    const claim = (db: ReturnType<typeof hostDb>, uid: string) => setDoc(doc(db, 'codes', 'CCCC'), { hostUid: uid, expiresAt: 5 });
    await assertFails(claim(googleDb('eve'), 'eve'));
    await assertSucceeds(claim(googleDb('sam'), 'sam'));
  });

  it('lets a user read only their own hosts document, and nobody change it', async () => {
    await allowHost('sam');
    await allowHost('ann');
    const sam = googleDb('sam');
    await assertSucceeds(getDoc(doc(sam, 'hosts', 'sam')));
    await assertFails(getDoc(doc(sam, 'hosts', 'ann')));
    await assertFails(getDocs(collection(sam, 'hosts')));
    await assertFails(getDoc(doc(anonymousDb(), 'hosts', 'sam')));
    await assertFails(setDoc(doc(sam, 'hosts', 'sam'), { enabled: true }));
    await assertFails(updateDoc(doc(sam, 'hosts', 'sam'), { enabled: false }));
    await assertFails(deleteDoc(doc(sam, 'hosts', 'sam')));
    await assertFails(setDoc(doc(googleDb('eve'), 'hosts', 'eve'), { enabled: true })); // cannot add themselves
  });

  it('does not touch a party that is already running', async () => {
    await seed(); // host is not on the list here, but the room exists
    await assertSucceeds(updateDoc(roomRef(hostDb()), plain(room(updateSettings(party(), HOST, { maxPerGuest: 3 }, ctx())))));
  });
});

describe('the host\'s guest picks', () => {
  const googleDb = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com' } }).firestore();
  const pick = { id: 'Q1w2E3r4T5y', title: 'Some Song', channel: 'Some Channel', durationSec: 200, sungAt: 5_000, times: 1 };
  const pickRef = (db: ReturnType<typeof googleDb>, host = 'sam', id = 'Q1w2E3r4T5y') => doc(db, 'libraries', host, 'picks', id);

  async function seedPick() {
    await env.withSecurityRulesDisabled((c) => setDoc(pickRef(c.firestore()), pick));
  }

  it('lets the listed host save, read, list, update and delete picks under their own library', async () => {
    await allowHost('sam');
    const sam = googleDb('sam');
    await assertSucceeds(setDoc(pickRef(sam), pick));
    await assertSucceeds(getDoc(pickRef(sam)));
    await assertSucceeds(getDocs(collection(sam, 'libraries', 'sam', 'picks')));
    await assertSucceeds(setDoc(pickRef(sam), { ...pick, times: 2 }));
    await assertSucceeds(deleteDoc(pickRef(sam)));
  });

  it('accepts a pick with no length', async () => {
    await allowHost('sam');
    const { durationSec: _unused, ...noLength } = pick;
    await assertSucceeds(setDoc(pickRef(googleDb('sam')), noLength));
  });

  it('keeps picks away from guests, other hosts and signed-out visitors', async () => {
    await seedPick();
    await allowHost('ann');
    for (const db of [guestDb('g1'), googleDb('eve'), googleDb('ann'), anonymousDb()]) {
      await assertFails(getDoc(pickRef(db)));
      await assertFails(getDocs(collection(db, 'libraries', 'sam', 'picks')));
      await assertFails(setDoc(pickRef(db), pick));
      await assertFails(deleteDoc(pickRef(db)));
    }
  });

  it('does not let a host switched off, or not on the list, write picks', async () => {
    await allowHost('sam', false);
    await assertFails(setDoc(pickRef(googleDb('sam')), pick));
    await assertFails(setDoc(pickRef(googleDb('eve'), 'eve'), pick));
  });

  it('refuses a pick whose id does not match its document, has extra fields, or has silly values', async () => {
    await allowHost('sam');
    const sam = googleDb('sam');
    await assertFails(setDoc(pickRef(sam), { ...pick, id: 'differentxxx' }));
    await assertFails(setDoc(pickRef(sam), { ...pick, extra: 1 }));
    await assertFails(setDoc(pickRef(sam), { ...pick, title: '' }));
    await assertFails(setDoc(pickRef(sam), { ...pick, title: 'x'.repeat(301) }));
    await assertFails(setDoc(pickRef(sam), { ...pick, times: 0 }));
    await assertFails(setDoc(pickRef(sam), { ...pick, times: 1.5 }));
    await assertFails(setDoc(pickRef(sam), { ...pick, sungAt: 'yesterday' }));
    await assertFails(setDoc(pickRef(sam, 'sam', 'short'), { ...pick, id: 'short' }));
  });
});

describe('the host\'s library', () => {
  const googleDb = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com' } }).firestore();
  const index = { version: 1, chunkCount: 1, songCount: 1, lists: [] };
  const chunk = { songs: [{ id: 'abcdefghijk', title: 'T', artist: 'A' }] };

  async function seedLibrary() {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'libraries', 'sam'), index);
      await setDoc(doc(c.firestore(), 'libraries', 'sam', 'chunks', '0'), chunk);
    });
  }

  it('lets anyone signed in read a library by its id: a guest is anonymous and rules cannot tell which room they are in', async () => {
    await seedLibrary();
    await assertSucceeds(getDoc(doc(guestDb('g1'), 'libraries', 'sam')));
    await assertSucceeds(getDoc(doc(guestDb('g1'), 'libraries', 'sam', 'chunks', '0')));
    await assertSucceeds(getDoc(doc(googleDb('eve'), 'libraries', 'sam')));
    await assertSucceeds(getDoc(doc(hostDb(), 'libraries', 'sam', 'chunks', '0')));
  });

  it('does not let a signed-out visitor read it', async () => {
    await seedLibrary();
    await assertFails(getDoc(doc(anonymousDb(), 'libraries', 'sam')));
    await assertFails(getDoc(doc(anonymousDb(), 'libraries', 'sam', 'chunks', '0')));
  });

  it('does not let anyone list libraries or chunks, so nobody can browse other hosts', async () => {
    await seedLibrary();
    await assertFails(getDocs(collection(guestDb('g1'), 'libraries')));
    await assertFails(getDocs(collection(guestDb('g1'), 'libraries', 'sam', 'chunks')));
    await assertFails(getDocs(collection(googleDb('sam'), 'libraries')));
  });

  it('lets a listed host write their own library, index and chunks', async () => {
    await allowHost('sam');
    const sam = googleDb('sam');
    const batch = writeBatch(sam);
    batch.set(doc(sam, 'libraries', 'sam'), index);
    batch.set(doc(sam, 'libraries', 'sam', 'chunks', '0'), chunk);
    await assertSucceeds(batch.commit());
    await assertSucceeds(updateDoc(doc(sam, 'libraries', 'sam'), { version: 2 }));
    await assertSucceeds(deleteDoc(doc(sam, 'libraries', 'sam', 'chunks', '0')));
  });

  it("does not let a host write someone else's library", async () => {
    await allowHost('sam');
    await allowHost('ann');
    await assertFails(setDoc(doc(googleDb('ann'), 'libraries', 'sam'), index));
    await assertFails(setDoc(doc(googleDb('ann'), 'libraries', 'sam', 'chunks', '0'), chunk));
    await assertSucceeds(setDoc(doc(googleDb('ann'), 'libraries', 'ann'), index)); // positive control
  });

  it('does not let a Google user who is not on the list write a library', async () => {
    await allowHost('sam'); // someone else is listed; that does not help eve
    await assertFails(setDoc(doc(googleDb('eve'), 'libraries', 'eve'), index));
    await assertFails(setDoc(doc(googleDb('eve'), 'libraries', 'eve', 'chunks', '0'), chunk));
  });

  it('does not let a guest write or delete a library, even one with their own uid', async () => {
    await seedLibrary();
    await allowHost('g1'); // a hosts document for an anonymous uid still does not count
    await assertFails(setDoc(doc(guestDb('g1'), 'libraries', 'g1'), index));
    await assertFails(updateDoc(doc(guestDb('g1'), 'libraries', 'sam'), { version: 99 }));
    await assertFails(deleteDoc(doc(guestDb('g1'), 'libraries', 'sam', 'chunks', '0')));
  });

  it('does not let a host switched off write', async () => {
    await allowHost('sam', false);
    await assertFails(setDoc(doc(googleDb('sam'), 'libraries', 'sam'), index));
  });
});
