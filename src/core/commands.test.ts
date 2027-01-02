// @vitest-environment node
import {
  addSong,
  banGuest,
  beginPlaying,
  createRoom,
  joinRoom,
  removeItem,
  reorder,
  singAgain,
  skip,
  startParty,
  songEnded,
  startNext,
  unbanGuest,
  updateSettings,
  type Context,
} from './commands';
import type { Actor, Room } from './model';

const HOST: Actor = { uid: 'host', isHost: true };
const A: Actor = { uid: 'A', isHost: false };
const B: Actor = { uid: 'B', isHost: false };
const C: Actor = { uid: 'C', isHost: false };

let n = 0;
const ctx = (now = 1_000): Context => ({ now, newId: () => `item${++n}` });

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
}

function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
}

function party(): Room {
  let room = createRoom('KQ7M', HOST.uid, ctx(0));
  for (const who of [HOST, A, B, C]) {
    room = ok(joinRoom(room, who.uid, { name: who.uid, avatar: '🎤' }, ctx(0))).room;
  }
  return room;
}

// Adds songs: 'A:s1' means guest A adds song s1.
function withQueue(room: Room, ...entries: string[]): Room {
  const actors: Record<string, Actor> = { A, B, C, host: HOST };
  for (const e of entries) {
    const [who, songId] = e.split(':') as [string, string];
    room = ok(addSong(room, actors[who]!, { songId, source: 'library' }, ctx())).room;
  }
  return room;
}

const order = (room: Room) => room.queue.map((i) => `${i.singerUid}:${i.songId}`).join(' ');

describe('createRoom and joinRoom', () => {
  it('starts empty with defaults and a 12 hour expiry', () => {
    const room = createRoom('KQ7M', 'host', ctx(5_000));
    expect(room).toMatchObject({
      code: 'KQ7M',
      hostUid: 'host',
      queue: [],
      history: [],
      now: null,
      control: null,
      banned: [],
      started: false,
      rev: 0,
      settings: { rotation: 'fifo', maxPerGuest: 10, open: false },
      expiresAt: 5_000 + 12 * 60 * 60 * 1000,
    });
  });

  it('adds a singer, trimming the name', () => {
    const room = ok(joinRoom(createRoom('K', 'host', ctx(0)), 'A', { name: '  Leo ', avatar: '🎸' }, ctx(50))).room;
    expect(room.singers['A']).toEqual({ name: 'Leo', avatar: '🎸', joinedAt: 50 });
    expect(room.rev).toBe(1);
  });

  it('keeps the original join time when someone rejoins with a new avatar', () => {
    let room = ok(joinRoom(createRoom('K', 'host', ctx(0)), 'A', { name: 'Leo', avatar: '🎸' }, ctx(50))).room;
    room = ok(joinRoom(room, 'A', { name: 'Leo', avatar: '🎹' }, ctx(90))).room;
    expect(room.singers['A']).toEqual({ name: 'Leo', avatar: '🎹', joinedAt: 50 });
  });

  it('rejects empty or very long names', () => {
    const room = createRoom('K', 'host', ctx(0));
    expect(joinRoom(room, 'A', { name: '   ', avatar: '🎸' }, ctx())).toEqual({ ok: false, error: 'invalid-name' });
    expect(joinRoom(room, 'A', { name: 'x'.repeat(25), avatar: '🎸' }, ctx())).toEqual({
      ok: false,
      error: 'invalid-name',
    });
  });

  it('rejects banned guests', () => {
    const banned = ok(banGuest(party(), HOST, 'C', ctx())).room;
    expect(joinRoom(banned, 'C', { name: 'C', avatar: '🎤' }, ctx())).toEqual({ ok: false, error: 'banned' });
  });
});

describe('addSong', () => {
  it('queues the song, counts it, bumps rev and pushes the expiry', () => {
    const room = party();
    const next = ok(addSong(room, A, { songId: 's1', source: 'library' }, ctx(7_000))).room;
    expect(next.queue).toEqual([
      { id: expect.any(String), songId: 's1', singerUid: 'A', addedAt: 7_000, source: 'library' },
    ]);
    expect(next.counts).toEqual({ A: 1 });
    expect(next.rev).toBe(room.rev + 1);
    expect(next.expiresAt).toBe(7_000 + 12 * 60 * 60 * 1000);
  });

  it('starts in first-come mode: songs are appended in the order they were added', () => {
    const room = withQueue(party(), 'A:s1', 'A:s2', 'B:s3');
    expect(room.settings.rotation).toBe('fifo');
    expect(order(room)).toBe('A:s1 A:s2 B:s3');
  });

  it('places songs by round-robin once the host switches to it, and back again', () => {
    let room = ok(updateSettings(party(), HOST, { rotation: 'round-robin' }, ctx())).room;
    room = withQueue(room, 'A:s1', 'A:s2', 'B:s3', 'C:s4');
    expect(order(room)).toBe('A:s1 B:s3 C:s4 A:s2');
    room = ok(updateSettings(room, HOST, { rotation: 'fifo' }, ctx())).room;
    room = withQueue(room, 'B:s5');
    expect(order(room)).toBe('A:s1 B:s3 C:s4 A:s2 B:s5');
  });

  it('keeps the song that is playing first', () => {
    let room = ok(updateSettings(party(), HOST, { rotation: 'round-robin' }, ctx())).room;
    room = withQueue(room, 'A:s1', 'B:s2');
    room = ok(startNext(room, HOST, ctx())).room;
    room = withQueue(room, 'A:s3', 'C:s4');
    expect(order(room)).toBe('A:s1 B:s2 C:s4 A:s3');
  });

  it('stops a guest at the per-guest limit, counting the song playing now', () => {
    let room = ok(updateSettings(party(), HOST, { maxPerGuest: 2 }, ctx())).room;
    room = withQueue(room, 'A:s1', 'A:s2');
    expect(addSong(room, A, { songId: 's3', source: 'library' }, ctx())).toEqual({ ok: false, error: 'limit-reached' });
    expect(ok(addSong(room, B, { songId: 's3', source: 'library' }, ctx())).room.queue).toHaveLength(3);
    // Once A's first song is sung, there is room again.
    room = ok(startNext(room, HOST, ctx())).room;
    room = ok(songEnded(room, HOST, ctx())).room;
    expect(ok(addSong(room, A, { songId: 's3', source: 'library' }, ctx())).room.counts['A']).toBe(2);
  });

  it('rejects banned and not-joined guests', () => {
    const room = party();
    const banned = ok(banGuest(room, HOST, 'C', ctx())).room;
    expect(addSong(banned, C, { songId: 's1', source: 'library' }, ctx())).toEqual({ ok: false, error: 'banned' });
    expect(addSong(room, { uid: 'stranger', isHost: false }, { songId: 's1', source: 'library' }, ctx())).toEqual({
      ok: false,
      error: 'not-joined',
    });
  });

  it('needs title, channel and duration for a link song, and keeps them', () => {
    const room = party();
    expect(addSong(room, A, { songId: 'yt1', source: 'link' }, ctx())).toEqual({ ok: false, error: 'missing-meta' });
    const meta = { title: 'Song', channel: 'Karaoke Co', durationSec: 200 };
    const next = ok(addSong(room, A, { songId: 'yt1', source: 'link', meta }, ctx())).room;
    expect(next.queue[0]).toMatchObject({ source: 'link', meta });
  });

  it('does not store meta on a library song', () => {
    const meta = { title: 'Song', channel: 'Karaoke Co', durationSec: 200 };
    const next = ok(addSong(party(), A, { songId: 's1', source: 'library', meta }, ctx())).room;
    expect(next.queue[0]).not.toHaveProperty('meta');
  });

  it('refuses the same song twice from the same guest, but not from different guests', () => {
    const room = withQueue(party(), 'A:s1');
    expect(addSong(room, A, { songId: 's1', source: 'library' }, ctx())).toEqual({ ok: false, error: 'already-queued' });
    expect(ok(addSong(room, B, { songId: 's1', source: 'library' }, ctx())).room.queue).toHaveLength(2);
  });

  it('does not change the room it was given', () => {
    const room = deepFreeze(party());
    expect(() => addSong(room, A, { songId: 's1', source: 'library' }, ctx())).not.toThrow();
  });
});

describe('removeItem', () => {
  it('lets a guest remove their own waiting song', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2');
    const id = room.queue[1]!.id;
    const next = ok(removeItem(room, B, id, ctx())).room;
    expect(order(next)).toBe('A:s1');
    expect(next.counts).toEqual({ A: 1 });
    expect(next.rev).toBe(room.rev + 1);
  });

  it("lets any guest in the room remove someone else's song (guests are trusted)", () => {
    const room = withQueue(party(), 'A:s1', 'B:s2');
    const id = room.queue[1]!.id;
    const next = ok(removeItem(room, A, id, ctx())).room;
    expect(order(next)).toBe('A:s1');
    expect(next.counts).toEqual({ A: 1 });
    expect(order(ok(removeItem(room, HOST, id, ctx())).room)).toBe('A:s1');
  });

  it('refuses a stranger and a banned guest', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2');
    const id = room.queue[1]!.id;
    expect(removeItem(room, { uid: 'Z', isHost: false }, id, ctx())).toEqual({ ok: false, error: 'not-joined' });
    const banned = ok(banGuest(room, HOST, 'C', ctx())).room;
    expect(removeItem(banned, C, id, ctx())).toEqual({ ok: false, error: 'banned' });
  });

  it('does not touch the order of the other songs', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2', 'C:s3', 'A:s4');
    const next = ok(removeItem(room, HOST, room.queue[1]!.id, ctx())).room;
    expect(order(next)).toBe('A:s1 C:s3 A:s4');
  });

  it('reports a missing item', () => {
    expect(removeItem(party(), HOST, 'nope', ctx())).toEqual({ ok: false, error: 'not-found' });
  });

  it('refuses to remove the song that is playing; the host skips it instead', () => {
    let room = withQueue(party(), 'A:s1');
    room = ok(startNext(room, HOST, ctx())).room;
    expect(removeItem(room, A, room.queue[0]!.id, ctx())).toEqual({ ok: false, error: 'is-playing' });
    expect(removeItem(room, HOST, room.queue[0]!.id, ctx())).toEqual({ ok: false, error: 'is-playing' });
  });
});

describe('startNext, beginPlaying, songEnded and skip', () => {
  it('shows the next song on the Next up card, then plays it', () => {
    let room = withQueue(party(), 'A:s1', 'B:s2');
    room = ok(startNext(room, HOST, ctx(2_000))).room;
    expect(room.now).toEqual({ itemId: room.queue[0]!.id, state: 'next-up', startedAt: 2_000, offsetSec: 0 });
    room = ok(beginPlaying(room, HOST, ctx(7_000))).room;
    expect(room.now).toEqual({ itemId: room.queue[0]!.id, state: 'playing', startedAt: 7_000, offsetSec: 0 });
  });

  it('only the host drives playback', () => {
    const room = withQueue(party(), 'A:s1');
    expect(startNext(room, A, ctx())).toEqual({ ok: false, error: 'forbidden' });
    const started = ok(startNext(room, HOST, ctx())).room;
    expect(beginPlaying(started, A, ctx())).toEqual({ ok: false, error: 'forbidden' });
    expect(songEnded(started, A, ctx())).toEqual({ ok: false, error: 'forbidden' });
    expect(skip(started, A, ctx())).toEqual({ ok: false, error: 'forbidden' });
  });

  it('refuses to start with an empty queue or while a song is on', () => {
    expect(startNext(party(), HOST, ctx())).toEqual({ ok: false, error: 'queue-empty' });
    const room = ok(startNext(withQueue(party(), 'A:s1'), HOST, ctx())).room;
    expect(startNext(room, HOST, ctx())).toEqual({ ok: false, error: 'already-playing' });
  });

  it('refuses to begin, end or skip when no song is on', () => {
    const room = withQueue(party(), 'A:s1');
    expect(beginPlaying(room, HOST, ctx())).toEqual({ ok: false, error: 'nothing-playing' });
    expect(songEnded(room, HOST, ctx())).toEqual({ ok: false, error: 'nothing-playing' });
    expect(skip(room, HOST, ctx())).toEqual({ ok: false, error: 'nothing-playing' });
  });

  it('removes a finished song, records it in Recently sung and updates counts', () => {
    let room = withQueue(party(), 'A:s1', 'B:s2');
    room = ok(startNext(room, HOST, ctx())).room;
    const done = ok(songEnded(room, HOST, ctx(9_000))).room;
    expect(order(done)).toBe('B:s2');
    expect(done.now).toBeNull();
    expect(done.counts).toEqual({ B: 1 });
    expect(done.history).toEqual([{ songId: 's1', singerUid: 'A', endedAt: 9_000 }]);
    expect(done.rev).toBe(room.rev + 1);
  });

  it('keeps only the last 50 songs in Recently sung', () => {
    let room = party();
    for (let i = 0; i < 55; i++) {
      room = ok(addSong(room, A, { songId: `s${i}`, source: 'library' }, ctx())).room;
      room = ok(startNext(room, HOST, ctx())).room;
      room = ok(songEnded(room, HOST, ctx(i))).room;
    }
    expect(room.history).toHaveLength(50);
    expect(room.history[0]!.songId).toBe('s5');
    expect(room.history.at(-1)!.songId).toBe('s54');
  });

  it('skips a song without adding it to Recently sung', () => {
    let room = withQueue(party(), 'A:s1', 'B:s2');
    room = ok(startNext(room, HOST, ctx())).room;
    const next = ok(skip(room, HOST, ctx())).room;
    expect(order(next)).toBe('B:s2');
    expect(next.history).toEqual([]);
    expect(next.now).toBeNull();
    expect(next.counts).toEqual({ B: 1 });
  });
});

describe('reorder', () => {
  it('lets the host move a waiting song', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2', 'C:s3');
    const moved = ok(reorder(room, HOST, room.queue[2]!.id, 1, ctx())).room;
    expect(order(moved)).toBe('A:s1 C:s3 B:s2');
    expect(moved.rev).toBe(room.rev + 1);
  });

  it('lets a guest in the room move a waiting song too', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2', 'C:s3');
    const moved = ok(reorder(room, A, room.queue[2]!.id, 1, ctx())).room;
    expect(order(moved)).toBe('A:s1 C:s3 B:s2');
  });

  it('refuses a stranger and a banned guest', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2', 'C:s3');
    const id = room.queue[2]!.id;
    expect(reorder(room, { uid: 'Z', isHost: false }, id, 1, ctx())).toEqual({ ok: false, error: 'not-joined' });
    const banned = ok(banGuest(room, HOST, 'C', ctx())).room;
    expect(reorder(banned, C, id, 1, ctx())).toEqual({ ok: false, error: 'banned' });
  });

  it('never moves the song that is playing or puts another song in front of it', () => {
    let room = withQueue(party(), 'A:s1', 'B:s2', 'C:s3');
    room = ok(startNext(room, HOST, ctx())).room;
    expect(reorder(room, HOST, room.queue[0]!.id, 2, ctx())).toEqual({ ok: false, error: 'is-playing' });
    expect(reorder(room, HOST, room.queue[2]!.id, 0, ctx())).toEqual({ ok: false, error: 'invalid-index' });
    expect(order(ok(reorder(room, HOST, room.queue[2]!.id, 1, ctx())).room)).toBe('A:s1 C:s3 B:s2');
  });

  it('rejects out-of-range positions and unknown items', () => {
    const room = withQueue(party(), 'A:s1', 'B:s2');
    expect(reorder(room, HOST, room.queue[0]!.id, 2, ctx())).toEqual({ ok: false, error: 'invalid-index' });
    expect(reorder(room, HOST, room.queue[0]!.id, -1, ctx())).toEqual({ ok: false, error: 'invalid-index' });
    expect(reorder(room, HOST, room.queue[0]!.id, 0.5, ctx())).toEqual({ ok: false, error: 'invalid-index' });
    expect(reorder(room, HOST, 'nope', 0, ctx())).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('adding a song by link', () => {
  const meta = { title: 'Some Song', channel: 'Some Channel' };

  it('queues it with its title and channel, and no length until Stage knows it', () => {
    const next = ok(addSong(party(), A, { songId: 'abcdefghijk', source: 'link', meta }, ctx(1_000))).room;
    expect(next.queue[0]).toMatchObject({ songId: 'abcdefghijk', source: 'link', meta });
    expect(Object.keys(next.queue[0]!.meta!)).not.toContain('durationSec');
  });

  it('refuses a link with no usable title', () => {
    expect(addSong(party(), A, { songId: 'abcdefghijk', source: 'link' }, ctx())).toEqual({ ok: false, error: 'missing-meta' });
    expect(addSong(party(), A, { songId: 'abcdefghijk', source: 'link', meta: { title: ' ', channel: 'c' } }, ctx())).toEqual({ ok: false, error: 'missing-meta' });
  });

  it('cuts an overlong title and channel to fit the shared room document', () => {
    const next = ok(addSong(party(), A, { songId: 'abcdefghijk', source: 'link', meta: { title: 'x'.repeat(1_000), channel: 'y'.repeat(1_000) } }, ctx())).room;
    expect([...next.queue[0]!.meta!.title]).toHaveLength(150);
    expect([...next.queue[0]!.meta!.channel]).toHaveLength(100);
  });

  it('refuses it when the host has turned links off, but library songs still work', () => {
    const off = ok(updateSettings(party(), HOST, { allowLinks: false }, ctx())).room;
    expect(addSong(off, A, { songId: 'abcdefghijk', source: 'link', meta }, ctx())).toEqual({ ok: false, error: 'links-off' });
    expect(addSong(off, A, { songId: 's1', source: 'library' }, ctx()).ok).toBe(true);
  });

  it('counts toward the guest\'s limit like any song', () => {
    const room = ok(updateSettings(party(), HOST, { maxPerGuest: 1 }, ctx())).room;
    const one = ok(addSong(room, A, { songId: 'abcdefghijk', source: 'link', meta }, ctx())).room;
    expect(addSong(one, A, { songId: 's2', source: 'library' }, ctx())).toEqual({ ok: false, error: 'limit-reached' });
  });
});

describe('updateSettings', () => {
  it('sets the link options, and only sensible ones', () => {
    const next = ok(updateSettings(party(), HOST, { allowLinks: false, maxLinkSec: 300 }, ctx())).room;
    expect(next.settings).toMatchObject({ allowLinks: false, maxLinkSec: 300 });
    for (const bad of [{ maxLinkSec: 59 }, { maxLinkSec: 3_601 }, { maxLinkSec: 90.5 }, { allowLinks: 'no' as unknown as boolean }]) {
      expect(updateSettings(party(), HOST, bad, ctx())).toEqual({ ok: false, error: 'invalid-settings' });
    }
  });

  it('shows the QR over the video only once the host switches it on', () => {
    expect(party().settings.videoQr).toBeUndefined();
    expect(ok(updateSettings(party(), HOST, { videoQr: true }, ctx())).room.settings.videoQr).toBe(true);
    expect(updateSettings(party(), A, { videoQr: true }, ctx())).toEqual({ ok: false, error: 'forbidden' });
    expect(updateSettings(party(), HOST, { videoQr: 'yes' as unknown as boolean }, ctx())).toEqual({ ok: false, error: 'invalid-settings' });
  });

  it('merges a partial change and keeps the rest', () => {
    const room = party();
    const next = ok(updateSettings(room, HOST, { maxPerGuest: 3 }, ctx())).room;
    expect(next.settings).toEqual({ rotation: 'fifo', maxPerGuest: 3, open: false });
    expect(next.rev).toBe(room.rev + 1);
  });

  it('is host-only', () => {
    expect(updateSettings(party(), A, { open: true }, ctx())).toEqual({ ok: false, error: 'forbidden' });
  });

  it('validates the values', () => {
    for (const bad of [0, -1, 1.5, 51, Number.NaN]) {
      expect(updateSettings(party(), HOST, { maxPerGuest: bad }, ctx())).toEqual({
        ok: false,
        error: 'invalid-settings',
      });
    }
    expect(updateSettings(party(), HOST, { rotation: 'random' as never }, ctx())).toEqual({
      ok: false,
      error: 'invalid-settings',
    });
  });

  it('does not drop songs already queued when the limit is lowered', () => {
    let room = withQueue(party(), 'A:s1', 'A:s2', 'A:s3');
    room = ok(updateSettings(room, HOST, { maxPerGuest: 1 }, ctx())).room;
    expect(room.queue).toHaveLength(3);
    expect(addSong(room, A, { songId: 's4', source: 'library' }, ctx())).toEqual({ ok: false, error: 'limit-reached' });
  });
});

describe('banGuest and unbanGuest', () => {
  it('bans a guest and removes their waiting songs, but lets the song playing finish', () => {
    let room = withQueue(party(), 'A:s1', 'B:s2', 'A:s3');
    room = ok(startNext(room, HOST, ctx())).room;
    const next = ok(banGuest(room, HOST, 'A', ctx())).room;
    expect(next.banned).toEqual(['A']);
    expect(order(next)).toBe('A:s1 B:s2');
    expect(next.counts).toEqual({ A: 1, B: 1 });
  });

  it('is host-only, cannot ban the host, and does not list a guest twice', () => {
    expect(banGuest(party(), A, 'B', ctx())).toEqual({ ok: false, error: 'forbidden' });
    expect(banGuest(party(), HOST, 'host', ctx())).toEqual({ ok: false, error: 'cannot-ban-host' });
    const once = ok(banGuest(party(), HOST, 'A', ctx())).room;
    expect(ok(banGuest(once, HOST, 'A', ctx())).room.banned).toEqual(['A']);
  });

  it('lets the host unban', () => {
    const room = ok(banGuest(party(), HOST, 'A', ctx())).room;
    expect(ok(unbanGuest(room, HOST, 'A', ctx())).room.banned).toEqual([]);
    expect(unbanGuest(room, A, 'A', ctx())).toEqual({ ok: false, error: 'forbidden' });
  });
});

describe('singAgain', () => {
  function afterOneSong() {
    let room = withQueue(party(), 'A:s1');
    room = ok(startNext(room, HOST, ctx())).room;
    return ok(songEnded(room, HOST, ctx())).room;
  }

  it('re-adds a song from Recently sung for any guest, by the usual rules', () => {
    const room = afterOneSong();
    const next = ok(singAgain(room, B, 's1', { source: 'library' }, ctx())).room;
    expect(order(next)).toBe('B:s1');
  });

  it('refuses a song that is not in Recently sung', () => {
    expect(singAgain(afterOneSong(), B, 'other', { source: 'library' }, ctx())).toEqual({
      ok: false,
      error: 'not-in-history',
    });
  });

  it('applies the same limits as addSong', () => {
    let room = ok(updateSettings(afterOneSong(), HOST, { maxPerGuest: 1 }, ctx())).room;
    room = withQueue(room, 'B:s9');
    expect(singAgain(room, B, 's1', { source: 'library' }, ctx())).toEqual({ ok: false, error: 'limit-reached' });
  });
});

describe('startParty', () => {
  it('starts out not started', () => {
    expect(createRoom('KQ7M', HOST.uid, ctx(0)).started).toBe(false);
  });

  it('lets the host mark the party as started', () => {
    const room = party();
    const next = ok(startParty(room, HOST, ctx())).room;
    expect(next.started).toBe(true);
    expect(next.rev).toBe(room.rev + 1);
  });

  it('is host-only', () => {
    expect(startParty(party(), A, ctx())).toEqual({ ok: false, error: 'forbidden' });
  });
});
