// @vitest-environment node
import { addSong, applyControl, banGuest, beginPlaying, clearNow, createRoom, joinRoom, sendControl, songEnded, startNext, stopMySong, type Context } from './commands';
import type { Actor, Room } from './model';

const HOST: Actor = { uid: 'host', isHost: true };
const A: Actor = { uid: 'A', isHost: false };

let n = 0;
const ctx = (now = 1_000): Context => ({ now, newId: () => `c${++n}` });
function ok(r: { ok: boolean }) {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return (r as { ok: true; room: Room }).room;
}

function playingRoom(): Room {
  let room = createRoom('BCDF', 'host', ctx(0));
  room = ok(joinRoom(room, 'A', { name: 'A', avatar: '🎤' }, ctx(0)));
  room = ok(addSong(room, A, { songId: 's1', source: 'library' }, ctx(0)));
  room = ok(addSong(room, A, { songId: 's2', source: 'library' }, ctx(0)));
  room = ok(startNext(room, HOST, ctx(0)));
  return ok(beginPlaying(room, HOST, ctx(1_000)));
}

describe('sendControl (the host phone asks)', () => {
  it('writes the command with a sequence number that grows with rev', () => {
    const room = playingRoom();
    const next = ok(sendControl(room, HOST, { cmd: 'pause' }, ctx()));
    expect(next.control).toEqual({ cmd: 'pause', seq: room.rev + 1, by: 'host' });
    expect(next.rev).toBe(room.rev + 1);
  });

  it('keeps the seek position', () => {
    const next = ok(sendControl(playingRoom(), HOST, { cmd: 'seek', arg: 42 }, ctx()));
    expect(next.control).toMatchObject({ cmd: 'seek', arg: 42 });
  });

  it('is host-only', () => {
    expect(sendControl(playingRoom(), A, { cmd: 'skip' }, ctx())).toEqual({ ok: false, error: 'forbidden' });
  });

  it('needs a song on', () => {
    const idle = createRoom('BCDF', 'host', ctx(0));
    expect(sendControl(idle, HOST, { cmd: 'skip' }, ctx())).toEqual({ ok: false, error: 'nothing-playing' });
  });

  it('rejects unknown commands and bad seek positions', () => {
    const room = playingRoom();
    expect(sendControl(room, HOST, { cmd: 'explode' as never }, ctx())).toEqual({ ok: false, error: 'invalid-control' });
    for (const arg of [undefined, -1, Number.NaN, Infinity]) {
      expect(sendControl(room, HOST, { cmd: 'seek', arg }, ctx())).toEqual({ ok: false, error: 'invalid-control' });
    }
  });

  it('a newer command replaces one Stage has not applied yet', () => {
    const room = ok(sendControl(playingRoom(), HOST, { cmd: 'pause' }, ctx()));
    const next = ok(sendControl(room, HOST, { cmd: 'skip' }, ctx()));
    expect(next.control).toMatchObject({ cmd: 'skip', seq: room.rev + 1 });
  });
});

describe('applyControl (Stage carries it out and clears it)', () => {
  const sent = (cmd: Parameters<typeof sendControl>[2], room = playingRoom()) => ok(sendControl(room, HOST, cmd, ctx()));

  it('pauses at the current position', () => {
    const next = ok(applyControl(sent({ cmd: 'pause' }), HOST, 73.5, ctx(9_000)));
    expect(next.now).toEqual({ itemId: next.queue[0]!.id, state: 'paused', startedAt: 9_000, offsetSec: 73.5 });
    expect(next.control).toBeNull();
  });

  it('resumes from where it paused', () => {
    const paused = ok(applyControl(sent({ cmd: 'pause' }), HOST, 73.5, ctx(9_000)));
    const next = ok(applyControl(sent({ cmd: 'resume' }, paused), HOST, 73.5, ctx(20_000)));
    expect(next.now).toMatchObject({ state: 'playing', startedAt: 20_000, offsetSec: 73.5 });
    expect(next.control).toBeNull();
  });

  it('seeks while playing', () => {
    const next = ok(applyControl(sent({ cmd: 'seek', arg: 120 }), HOST, 10, ctx(9_000)));
    expect(next.now).toMatchObject({ state: 'playing', startedAt: 9_000, offsetSec: 120 });
  });

  it('seeks while paused and stays paused', () => {
    const paused = ok(applyControl(sent({ cmd: 'pause' }), HOST, 73.5, ctx(9_000)));
    const next = ok(applyControl(sent({ cmd: 'seek', arg: 5 }, paused), HOST, 73.5, ctx(10_000)));
    expect(next.now).toMatchObject({ state: 'paused', offsetSec: 5 });
  });

  it('skips: removes the song without adding it to Recently sung', () => {
    const next = ok(applyControl(sent({ cmd: 'skip' }), HOST, 10, ctx(9_000)));
    expect(next.queue.map((i) => i.songId)).toEqual(['s2']);
    expect(next.history).toEqual([]);
    expect(next.now).toBeNull();
    expect(next.control).toBeNull();
    expect(next.counts).toEqual({ A: 1 });
  });

  it('quietly clears a command that no longer makes sense', () => {
    const paused = ok(applyControl(sent({ cmd: 'pause' }), HOST, 10, ctx(9_000)));
    const again = ok(applyControl(sent({ cmd: 'pause' }, paused), HOST, 10, ctx(10_000)));
    expect(again.now).toEqual(paused.now);
    expect(again.control).toBeNull();
    expect(again.rev).toBe(paused.rev + 2); // the send, then the clear
  });

  it('is host-only and needs a command', () => {
    expect(applyControl(sent({ cmd: 'pause' }), A, 0, ctx())).toEqual({ ok: false, error: 'forbidden' });
    expect(applyControl(playingRoom(), HOST, 0, ctx())).toEqual({ ok: false, error: 'no-control' });
  });
});

describe('clearNow (recovering a stuck Stage)', () => {
  it('forgets the song marked as playing without touching the queue', () => {
    const room = playingRoom();
    const next = ok(clearNow(room, HOST, ctx()));
    expect(next.now).toBeNull();
    expect(next.queue).toEqual(room.queue);
    expect(next.counts).toEqual(room.counts);
    expect(next.history).toEqual([]);
    expect(next.rev).toBe(room.rev + 1);
  });

  it('is host-only and needs something marked as playing', () => {
    expect(clearNow(playingRoom(), A, ctx())).toEqual({ ok: false, error: 'forbidden' });
    expect(clearNow(createRoom('BCDF', 'host', ctx(0)), HOST, ctx())).toEqual({ ok: false, error: 'nothing-playing' });
  });
});

describe('stopMySong (the singer ends their own song early)', () => {
  const B: Actor = { uid: 'B', isHost: false };
  const withB = (room: Room) => ok(joinRoom(room, 'B', { name: 'B', avatar: '🎸' }, ctx(0)));

  it('asks Stage to skip, naming the song, when the singer of the playing song asks', () => {
    const room = playingRoom();
    const next = ok(stopMySong(room, A, ctx()));
    expect(next.control).toEqual({ cmd: 'skip', itemId: room.queue[0]!.id, seq: room.rev + 1, by: 'A' });
    expect(next.rev).toBe(room.rev + 1);
  });

  it('works during the Next up card too', () => {
    let room = createRoom('BCDF', 'host', ctx(0));
    room = ok(joinRoom(room, 'A', { name: 'A', avatar: '🎤' }, ctx(0)));
    room = ok(addSong(room, A, { songId: 's1', source: 'library' }, ctx(0)));
    room = ok(startNext(room, HOST, ctx(0)));
    expect(stopMySong(room, A, ctx())).toMatchObject({ ok: true });
  });

  it("refuses someone else's song, and says when nothing is playing", () => {
    expect(stopMySong(withB(playingRoom()), B, ctx())).toEqual({ ok: false, error: 'forbidden' });
    let room = createRoom('BCDF', 'host', ctx(0));
    room = ok(joinRoom(room, 'A', { name: 'A', avatar: '🎤' }, ctx(0)));
    room = ok(addSong(room, A, { songId: 's1', source: 'library' }, ctx(0)));
    expect(stopMySong(room, A, ctx())).toEqual({ ok: false, error: 'nothing-playing' });
  });

  it('refuses a banned singer', () => {
    const room = ok(banGuest(playingRoom(), HOST, 'A', ctx()));
    expect(stopMySong(room, A, ctx())).toEqual({ ok: false, error: 'banned' });
  });
});

describe('applyControl with a named song', () => {
  it('skips when the named song is still the one playing', () => {
    const room = ok(stopMySong(playingRoom(), A, ctx()));
    const next = ok(applyControl(room, HOST, 30, ctx()));
    expect(next.queue.map((i) => i.songId)).toEqual(['s2']);
    expect(next.control).toBeNull();
  });

  it('only clears the request when the song already ended, so the next singer is safe', () => {
    const asked = ok(stopMySong(playingRoom(), A, ctx()));
    // The song ended on its own before Stage saw the request, and s2 is up next.
    const ended = ok(songEnded(asked, HOST, ctx()));
    const afterEnd = ok(startNext(ended, HOST, ctx()));
    expect(afterEnd.control).not.toBeNull();
    const next = ok(applyControl(afterEnd, HOST, 0, ctx()));
    expect(next.queue.map((i) => i.songId)).toEqual(['s2']);
    expect(next.control).toBeNull();
  });
});
