// The real adapters against the Auth and Firestore emulators: a host and several guests, each
// with their own Firebase app, running the party flows end to end.
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { deleteApp } from 'firebase/app';
import { addSong, banGuest, sendControl, startNext, updateSettings } from '../src/core/commands';
import type { Room } from '../src/core/model';
import { createFirebaseAuth } from '../src/adapters/firebase-auth';
import { EMULATOR_CONFIG, createFirebase, type FirebaseHandles } from '../src/adapters/firebase-app';
import { createFirestoreRoomSync } from '../src/adapters/firestore-room';
import { isValidJoinKey, isValidRoomCode } from '../src/core/roomCode';
import { NotAllowedToHostError, type RoomSync } from '../src/ports/RoomSync';

const opened: FirebaseHandles[] = [];
let appCount = 0;

function client(random?: (max: number) => number) {
  const fb = createFirebase(EMULATOR_CONFIG, { name: `client-${++appCount}`, emulators: true, persistence: 'memory' });
  opened.push(fb);
  const auth = createFirebaseAuth(fb.auth);
  let n = 0;
  const sync: RoomSync = createFirestoreRoomSync({ db: fb.db, auth, random, newId: () => `item-${appCount}-${++n}` });
  return { fb, auth, sync };
}

// The owner puts a host on the list by hand in the Firebase console. The emulator's REST API
// with the "owner" bearer token does the same thing, skipping the security rules.
async function allowHost(uid: string, enabled = true) {
  const res = await fetch(`http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents/hosts/${uid}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { enabled: { booleanValue: enabled } } }),
  });
  if (!res.ok) throw new Error(`could not add the host: ${res.status}`);
}

// The Auth emulator accepts a JSON string as a Google ID token. By default the account is also
// put on the list of hosts; pass listed: false to test someone who is not.
async function signInAsHost(c: ReturnType<typeof client>, sub = 'host-1', listed = true) {
  const token = JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true });
  await signInWithCredential(c.fb.auth, GoogleAuthProvider.credential(token));
  if (listed) await allowHost(c.auth.current()!.uid);
}

async function newParty() {
  const host = client();
  await signInAsHost(host);
  const created = await host.sync.createRoom();
  return { host, ...created };
}

async function guestJoins(code: string, key: string | null, name = 'Guest') {
  const guest = client();
  const user = await guest.auth.signInGuest();
  const joined = await guest.sync.join(code, key, { name, avatar: '🎤' });
  return { guest, user, joined };
}

// Resolves with the first room state that satisfies the test.
function waitForRoom(sync: RoomSync, code: string, ok: (room: Room | null) => boolean): Promise<Room | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for the room')), 8_000);
    const stop = sync.watch(
      code,
      (room) => {
        if (ok(room)) {
          clearTimeout(timer);
          stop();
          resolve(room);
        }
      },
      reject,
    );
  });
}

async function wipeEmulators() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-guestlight/databases/(default)/documents', { method: 'DELETE' });
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-guestlight/accounts', { method: 'DELETE' });
}

beforeEach(wipeEmulators);
afterAll(async () => {
  await Promise.all(opened.map((fb) => deleteApp(fb.app)));
});

describe('creating a room', () => {
  it('claims a code, makes a join key and stores a room owned by the host', async () => {
    const { host, code, joinKey, room } = await newParty();
    expect(isValidRoomCode(code)).toBe(true);
    expect(isValidJoinKey(joinKey)).toBe(true);
    expect(room.hostUid).toBe(host.auth.current()!.uid);
    const seen = await waitForRoom(host.sync, code, (r) => r !== null);
    expect(seen).toMatchObject({ code, hostUid: room.hostUid, queue: [], rev: 0 });
  });

  it('does not put the join key itself in the room', async () => {
    const { host, code, joinKey } = await newParty();
    const seen = await waitForRoom(host.sync, code, (r) => r !== null);
    expect(JSON.stringify(seen)).not.toContain(joinKey);
  });

  it('tells a Google account that is not on the list, without retrying codes', async () => {
    const stranger = client();
    await signInAsHost(stranger, 'stranger', false);
    await expect(stranger.sync.createRoom()).rejects.toBeInstanceOf(NotAllowedToHostError);
  });

  it('works for the same account once the owner adds it, and not after it is switched off', async () => {
    const sam = client();
    await signInAsHost(sam, 'sam', false);
    await expect(sam.sync.createRoom()).rejects.toBeInstanceOf(NotAllowedToHostError);

    await allowHost(sam.auth.current()!.uid);
    await expect(sam.sync.createRoom()).resolves.toMatchObject({ room: { hostUid: sam.auth.current()!.uid } });

    await allowHost(sam.auth.current()!.uid, false);
    await expect(sam.sync.createRoom()).rejects.toBeInstanceOf(NotAllowedToHostError);
  });

  it('refuses a guest who is not signed in with Google', async () => {
    const guest = client();
    await guest.auth.signInGuest();
    await expect(guest.sync.createRoom()).rejects.toThrow(/Google/);
  });

  it('tries another code when the first one is already taken', async () => {
    const first = client(() => 0); // always BBBB / AAAAAAAA
    await signInAsHost(first, 'host-a');
    const taken = await first.sync.createRoom();
    expect(taken.code).toBe('BBBB');

    const values = [0, 0, 0, 0, ...Array(8).fill(0), 1, 1, 1, 1, ...Array(8).fill(1)]; // BBBB again, then CCCC
    let i = 0;
    const second = client(() => values[i++ % values.length]!);
    await signInAsHost(second, 'host-b');
    const room = await second.sync.createRoom();
    expect(room.code).toBe('CCCC');
  });
});

describe('joining', () => {
  it('lets a guest in with the key and adds their singer entry', async () => {
    const { host, code, joinKey } = await newParty();
    const { user, joined } = await guestJoins(code, joinKey, 'Leo');
    expect(joined).toEqual({ ok: true });
    const room = await waitForRoom(host.sync, code, (r) => !!r?.singers[user.uid]);
    expect(room!.singers[user.uid]).toMatchObject({ name: 'Leo', avatar: '🎤' });
  });

  it('rejects a wrong key, an unknown room and a malformed code', async () => {
    const { code } = await newParty();
    expect((await guestJoins(code, 'ZZZZZZZZ')).joined).toEqual({ ok: false, error: 'rejected' });
    expect((await guestJoins('ZZZZ', 'ABCDEFGH')).joined).toEqual({ ok: false, error: 'rejected' });
    expect((await guestJoins('KQ7M', 'ABCDEFGH')).joined).toEqual({ ok: false, error: 'invalid-code' });
    expect((await guestJoins(code, 'short')).joined).toEqual({ ok: false, error: 'rejected' });
  });

  it('accepts the code the way a guest types it', async () => {
    const { code, joinKey } = await newParty();
    const typed = `${code.slice(0, 2)} ${code.slice(2)}`.toLowerCase();
    expect((await guestJoins(typed, joinKey)).joined).toEqual({ ok: true });
  });

  it('rejects an empty name', async () => {
    const { code, joinKey } = await newParty();
    expect((await guestJoins(code, joinKey, '   ')).joined).toEqual({ ok: false, error: 'invalid-name' });
  });

  it('lets a returning guest rejoin and change their avatar', async () => {
    const { host, code, joinKey } = await newParty();
    const { guest, user } = await guestJoins(code, joinKey, 'Leo');
    expect(await guest.sync.join(code, joinKey, { name: 'Leo', avatar: '🎸' })).toEqual({ ok: true });
    const room = await waitForRoom(host.sync, code, (r) => r?.singers[user.uid]?.avatar === '🎸');
    expect(Object.keys(room!.singers)).toEqual([user.uid]);
  });

  it('keeps a banned guest out, even with the key', async () => {
    const { host, code, joinKey } = await newParty();
    const { guest, user } = await guestJoins(code, joinKey, 'Troll');
    await host.sync.run(code, (room, ctx, actor) => banGuest(room, actor, user.uid, ctx));
    await waitForRoom(guest.sync, code, (r) => r === null); // the banned guest can no longer read the room
    expect(await guest.sync.join(code, joinKey, { name: 'Troll', avatar: '🎤' })).toEqual({ ok: false, error: 'rejected' });
  });

  it('lets a guest into an open room without a key', async () => {
    const { host, code } = await newParty();
    await host.sync.run(code, (room, ctx, actor) => updateSettings(room, actor, { open: true }, ctx));
    expect((await guestJoins(code, null)).joined).toEqual({ ok: true });
  });

  it('refuses a keyless guest when the room is closed', async () => {
    const { code } = await newParty();
    expect((await guestJoins(code, null)).joined).toEqual({ ok: false, error: 'rejected' });
  });
});

describe('running commands', () => {
  it("shows a guest's song on the host's screen", async () => {
    const { host, code, joinKey } = await newParty();
    const { guest, user } = await guestJoins(code, joinKey, 'Leo');
    const added = await guest.sync.run(code, (room, ctx, actor) => addSong(room, actor, { songId: 's1', source: 'library' }, ctx));
    expect(added.ok).toBe(true);
    const room = await waitForRoom(host.sync, code, (r) => (r?.queue.length ?? 0) === 1);
    expect(room!.queue[0]).toMatchObject({ songId: 's1', singerUid: user.uid });
    expect(room!.counts).toEqual({ [user.uid]: 1 });
  });

  it('applies the core rules before writing', async () => {
    const { host, code, joinKey } = await newParty();
    const { guest } = await guestJoins(code, joinKey);
    await host.sync.run(code, (room, ctx, actor) => updateSettings(room, actor, { maxPerGuest: 1 }, ctx));
    const add = (songId: string) => guest.sync.run(code, (room, ctx, actor) => addSong(room, actor, { songId, source: 'library' }, ctx));
    expect((await add('s1')).ok).toBe(true);
    expect(await add('s2')).toEqual({ ok: false, error: 'limit-reached' });
  });

  it('keeps every join and every song when ten guests act at once', async () => {
    const { host, code, joinKey } = await newParty();
    const guests = await Promise.all(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((name) => guestJoins(code, joinKey, name)));
    const results = await Promise.all(
      guests.map(({ guest }, i) =>
        guest.sync.run(code, (room, ctx, actor) => addSong(room, actor, { songId: `s${i}`, source: 'library' }, ctx)),
      ),
    );
    expect(guests.map((g) => g.joined)).toEqual(guests.map(() => ({ ok: true })));
    expect(results.every((r) => r.ok)).toBe(true);
    const room = await waitForRoom(host.sync, code, (r) => (r?.queue.length ?? 0) === 10);
    expect(new Set(room!.queue.map((q) => q.songId)).size).toBe(10);
    expect(room!.rev).toBe(20); // 10 joins + 10 adds, each +1
  });

  it("lets the host's phone ask and Stage carry out a skip", async () => {
    const { host, code, joinKey } = await newParty();
    const { guest } = await guestJoins(code, joinKey);
    await guest.sync.run(code, (room, ctx, actor) => addSong(room, actor, { songId: 's1', source: 'library' }, ctx));
    await host.sync.run(code, (room, ctx, actor) => startNext(room, actor, ctx));
    const asked = await host.sync.run(code, (room, ctx, actor) => sendControl(room, actor, { cmd: 'skip' }, ctx));
    expect(asked.ok).toBe(true);
    const room = await waitForRoom(host.sync, code, (r) => r?.control?.cmd === 'skip');
    expect(room!.control).toMatchObject({ cmd: 'skip', by: host.auth.current()!.uid });
  });

  it('refuses a guest trying host commands', async () => {
    const { code, joinKey } = await newParty();
    const { guest } = await guestJoins(code, joinKey);
    const result = await guest.sync.run(code, (room, ctx, actor) => startNext(room, actor, ctx));
    expect(result).toEqual({ ok: false, error: 'forbidden' });
  });

  it('denies a stranger who has not joined, and shows them no room', async () => {
    const { code } = await newParty();
    const stranger = client();
    await stranger.auth.signInGuest();
    const result = await stranger.sync.run(code, (room, ctx, actor) => addSong(room, actor, { songId: 's1', source: 'library' }, ctx));
    expect(result).toEqual({ ok: false, error: 'denied' });
    expect(await waitForRoom(stranger.sync, code, () => true)).toBeNull();
  });

  it('needs a signed-in user', async () => {
    const { code } = await newParty();
    const nobody = client();
    const result = await nobody.sync.run(code, (room, ctx, actor) => addSong(room, actor, { songId: 's1', source: 'library' }, ctx));
    expect(result).toEqual({ ok: false, error: 'not-signed-in' });
  });
});

describe('the host on a second device', () => {
  it('can read and change the room without a member document', async () => {
    const { host, code } = await newParty();
    const phone = client();
    await signInAsHost(phone); // same Google account, another device
    expect(phone.auth.current()!.uid).toBe(host.auth.current()!.uid);
    const room = await waitForRoom(phone.sync, code, (r) => r !== null);
    expect(room!.hostUid).toBe(phone.auth.current()!.uid);
    const joined = await phone.sync.join(code, null, { name: 'Maya', avatar: '👑' });
    expect(joined).toEqual({ ok: true });
  });
});

describe('ending the party', () => {
  it('removes the room, its members and its code claim', async () => {
    const { host, code, joinKey } = await newParty();
    const { guest } = await guestJoins(code, joinKey, 'Leo');
    await host.sync.endRoom(code);
    expect(await waitForRoom(host.sync, code, () => true)).toBeNull();
    expect(await waitForRoom(guest.sync, code, () => true)).toBeNull();
    // The guest's membership went with it: the old key no longer gets them back in.
    expect(await guest.sync.join(code, joinKey, { name: 'Leo', avatar: '🎤' })).toEqual({ ok: false, error: 'rejected' });
  });

  it('removes the host’s expired parties, and nothing else', async () => {
    const { host, code: current } = await newParty();
    // A party last used 13 hours ago, made with a clock set back that far.
    const past = createFirestoreRoomSync({ db: host.fb.db, auth: host.auth, now: () => Date.now() - 13 * 3_600_000 });
    const expired = await past.createRoom();
    const { guest } = await guestJoins(expired.code, expired.joinKey, 'Leo');
    // Joining counted as use, so the host's next change, by the old clock, ages it again.
    await past.run(expired.code, (room, ctx, actor) => updateSettings(room, actor, { maxPerGuest: 4 }, ctx));
    const forgotten = await past.createRoom();

    const other = client();
    await signInAsHost(other, 'host-2');
    const theirs = await createFirestoreRoomSync({ db: other.fb.db, auth: other.auth, now: () => 0 }).createRoom();

    await host.sync.removeExpiredRooms(forgotten.code);

    const roomOf = (sync: RoomSync, code: string) => waitForRoom(sync, code, () => true);
    expect(await roomOf(host.sync, expired.code)).toBeNull();
    expect(await roomOf(guest.sync, expired.code)).toBeNull();
    expect(await roomOf(host.sync, forgotten.code)).not.toBeNull(); // the one to keep
    expect(await roomOf(host.sync, current)).not.toBeNull(); // not expired
    expect(await roomOf(other.sync, theirs.code)).not.toBeNull(); // someone else's
  });

  it('frees the code for a new party', async () => {
    const first = client(() => 0);
    await signInAsHost(first);
    const one = await first.sync.createRoom();
    await first.sync.endRoom(one.code);
    const two = await first.sync.createRoom();
    expect(two.code).toBe(one.code);
  });

  it('is refused for anyone but the host', async () => {
    const { code, joinKey } = await newParty();
    const { guest } = await guestJoins(code, joinKey);
    await expect(guest.sync.endRoom(code)).rejects.toThrow();
  });
});
