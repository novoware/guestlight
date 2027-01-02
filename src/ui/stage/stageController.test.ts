import { addSong, joinRoom, sendControl, startNext, stopMySong, updateSettings, type Context } from '../../core/commands';
import type { GuestPick } from '../../core/linkSongs';
import type { Room } from '../../core/model';
import { createFakePlayer, type FakePlayer } from '../../adapters/fake-player';
import { createFakeAuth } from '../../test/fakeAuth';
import { createMemoryRoomSync, type MemoryRoomSync } from '../../test/memoryRoom';
import { StageController } from './stageController';

const HOST = { uid: 'host', isHost: true };
const A = { uid: 'A', isHost: false };
const B = { uid: 'B', isHost: false };

let sync: MemoryRoomSync;
let player: FakePlayer;
let controller: StageController;
let code: string;
let n = 0;
const ctx = (): Context => ({ now: sync.clock.now, newId: () => `q${++n}` });

// Moves the clock and the timers forward together, letting promises settle.
async function advance(ms: number) {
  sync.clock.now += ms;
  await vi.advanceTimersByTimeAsync(ms);
}

const room = () => sync.get(code)!;
function change(fn: (r: Room) => Room) {
  sync.set(fn(room()));
}
function queueSongs(...entries: string[]) {
  // 'A:vidA1' means guest A queues the song with video id vidA1.
  change((r) => {
    for (const e of entries) {
      const [who, songId] = e.split(':') as ['A' | 'B', string];
      const actor = who === 'A' ? A : B;
      if (!r.singers[actor.uid]) {
        const j = joinRoom(r, actor.uid, { name: who, avatar: '🎤' }, ctx());
        if (j.ok) r = j.room;
      }
      const res = addSong(r, actor, { songId, source: 'library' }, ctx());
      if (!res.ok) throw new Error(res.error);
      r = res.room;
    }
    return r;
  });
}

// A guest brings a song by link.
function queueLink(who: 'A' | 'B', songId: string, title = 'A Link Song') {
  change((r) => {
    const actor = who === 'A' ? A : B;
    if (!r.singers[actor.uid]) {
      const j = joinRoom(r, actor.uid, { name: who, avatar: '🎤' }, ctx());
      if (j.ok) r = j.room;
    }
    const res = addSong(r, actor, { songId, source: 'link', meta: { title, channel: 'Some Channel' } }, ctx());
    if (!res.ok) throw new Error(res.error);
    return res.room;
  });
}

let sung: GuestPick[];

async function startController(p: FakePlayer = player) {
  sung = [];
  controller = new StageController({
    onLinkSung: (pick) => sung.push(pick),
    sync,
    code,
    player: p,
    now: () => sync.clock.now,
    schedule: (fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  });
  sync.watch(
    code,
    (r) => r && controller.onRoom(r),
    () => {},
  );
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(async () => {
  vi.useFakeTimers();
  n = 0;
  const auth = createFakeAuth(HOST);
  sync = createMemoryRoomSync(auth);
  player = createFakePlayer();
  code = (await sync.createRoom()).code;
});
afterEach(() => {
  controller?.dispose();
  vi.useRealTimers();
});

describe('playing the queue', () => {
  it('does nothing while the queue is empty', async () => {
    await startController();
    await advance(60_000);
    expect(room().now).toBeNull();
    expect(player.loads).toEqual([]);
  });

  it('shows the Next up card first, then plays after 5 seconds', async () => {
    queueSongs('A:vidA1');
    await startController();
    expect(room().now).toMatchObject({ state: 'next-up' });
    expect(player.loads).toEqual([]);
    await advance(4_900);
    expect(player.loads).toEqual([]);
    await advance(200);
    expect(room().now).toMatchObject({ state: 'playing' });
    expect(player.loads).toEqual([{ videoId: 'vidA1', startSec: 0 }]);
  });

  it('removes a song when it ends, records it, and moves on to the next', async () => {
    queueSongs('A:vidA1', 'B:vidB1');
    await startController();
    await advance(5_000);
    player.emit.ended();
    await advance(0);
    expect(room().history.map((h) => h.songId)).toEqual(['vidA1']);
    expect(room().queue.map((q) => q.songId)).toEqual(['vidB1']);
    expect(room().now).toMatchObject({ state: 'next-up' });
    await advance(5_000);
    expect(player.loads.map((l) => l.videoId)).toEqual(['vidA1', 'vidB1']);
  });

  it('plays a whole queue in order without anyone touching it', async () => {
    queueSongs('A:v1', 'B:v2', 'A:v3');
    await startController();
    for (let i = 0; i < 3; i++) {
      await advance(5_000);
      player.emit.ended();
      await advance(0);
    }
    expect(room().queue).toEqual([]);
    expect(room().now).toBeNull();
    expect(room().history).toHaveLength(3);
    expect(player.loads.map((l) => l.videoId)).toEqual(['v1', 'v2', 'v3']);
  });

  it('picks up a song added while it was idle', async () => {
    await startController();
    await advance(10_000);
    queueSongs('A:late');
    await advance(5_000);
    expect(player.loads.map((l) => l.videoId)).toEqual(['late']);
  });

  it('ignores a second "ended" for the same song', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.emit.ended();
    player.emit.ended();
    await advance(0);
    expect(room().history).toHaveLength(1);
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
  });

  it('does not treat the end of a video as the end of a song before it has started', async () => {
    queueSongs('A:v1');
    await startController();
    player.emit.ended(); // still on the Next up card
    await advance(0);
    expect(room().queue).toHaveLength(1);
  });
});

describe('unplayable videos', () => {
  it.each([2, 5, 100, 101, 150])('skips a song when YouTube reports error %i, without adding it to Recently sung', async (code) => {
    queueSongs('A:bad', 'B:good');
    await startController();
    await advance(5_000);
    player.emit.error(code);
    await advance(0);
    expect(room().history).toEqual([]);
    expect(room().queue.map((q) => q.songId)).toEqual(['good']);
    await advance(5_000);
    expect(player.loads.map((l) => l.videoId)).toEqual(['bad', 'good']);
  });
});

describe('songs brought by link', () => {
  it('plays a link song like any other', async () => {
    queueLink('A', 'linkvideo01');
    await startController();
    await advance(5_000);
    expect(player.loads.map((l) => l.videoId)).toEqual(['linkvideo01']);
  });

  it('hands a link song that was sung to the end to the host\'s inbox, with its real length', async () => {
    queueLink('A', 'linkvideo01', 'Some Song');
    await startController();
    await advance(5_000);
    player.duration = 213;
    player.emit.playing();
    player.emit.ended();
    await advance(0);
    expect(sung).toEqual([{ id: 'linkvideo01', title: 'Some Song', channel: 'Some Channel', durationSec: 213, sungAt: sync.clock.now, times: 1 }]);
    expect(room().history.map((h) => h.songId)).toEqual(['linkvideo01']);
  });

  it('does not hand over a library song, or a link song that was skipped or failed', async () => {
    queueSongs('A:vidA1');
    queueLink('B', 'linkvideo01');
    queueLink('B', 'linkvideo02');
    await startController();
    await advance(5_000);
    player.emit.ended(); // the library song
    await advance(0);
    await advance(5_000);
    player.emit.error(101); // the first link song cannot play
    await advance(0);
    await advance(5_000);
    expect(sung).toEqual([]);
    player.emit.ended(); // the second link song
    await advance(0);
    expect(sung.map((p) => p.id)).toEqual(['linkvideo02']);
  });

  it('hands a link song over once, even if the player says ended twice', async () => {
    queueLink('A', 'linkvideo01');
    await startController();
    await advance(5_000);
    player.emit.ended();
    player.emit.ended();
    await advance(0);
    expect(sung).toHaveLength(1);
  });

  it('leaves the length out when the player never learned it', async () => {
    queueLink('A', 'linkvideo01');
    await startController();
    await advance(5_000);
    player.emit.ended();
    await advance(0);
    expect(Object.keys(sung[0]!)).not.toContain('durationSec');
  });

  it('skips a link song longer than the host\'s limit, without recording it as sung', async () => {
    change((r) => (updateSettings(r, HOST, { maxLinkSec: 300 }, ctx()) as { ok: true; room: Room }).room);
    queueLink('A', 'longlongl01');
    queueSongs('B:vidB1');
    await startController();
    await advance(5_000);
    player.duration = 3_600;
    player.emit.playing();
    await advance(0);
    expect(room().history).toEqual([]);
    expect(room().queue.map((q) => q.songId)).toEqual(['vidB1']);
    expect(sung).toEqual([]);
  });

  it('uses 10 minutes as the limit when the host set none', async () => {
    queueLink('A', 'linkvideo01');
    await startController();
    await advance(5_000);
    player.duration = 599;
    player.emit.playing();
    await advance(0);
    expect(room().queue.map((q) => q.songId)).toEqual(['linkvideo01']); // still playing
    player.duration = 601;
    player.emit.playing();
    await advance(0);
    expect(room().queue).toEqual([]);
  });

  it('never skips a library song for its length', async () => {
    queueSongs('A:vidA1');
    await startController();
    await advance(5_000);
    player.duration = 7_200;
    player.emit.playing();
    await advance(0);
    expect(room().queue.map((q) => q.songId)).toEqual(['vidA1']);
  });
});

describe('commands from the host phone', () => {
  const ask = (cmd: Parameters<typeof sendControl>[2]) => change((r) => {
    const res = sendControl(r, HOST, cmd, ctx());
    if (!res.ok) throw new Error(res.error);
    return res.room;
  });

  it('stops the video at once when the last song is skipped', async () => {
    queueSongs('A:v1');
    await startController();
    await advance(5_000);
    expect(player.state).toBe('playing');
    ask({ cmd: 'skip' });
    await advance(0);
    expect(player.state).toBe('idle');
  });

  it('stops the skipped video while the next singer’s card shows, then plays theirs', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    ask({ cmd: 'pause' });
    await advance(0);
    ask({ cmd: 'skip' });
    await advance(0);
    expect(room().now).toMatchObject({ state: 'next-up' });
    expect(player.state).toBe('idle');
    await advance(5_000);
    expect(player.state).toBe('playing');
    expect(player.loads.map((l) => l.videoId)).toEqual(['v1', 'v2']);
  });

  it('skips the song that is playing', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    ask({ cmd: 'skip' });
    await advance(0);
    expect(room().control).toBeNull();
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
    expect(room().history).toEqual([]);
  });

  it('skips when the singer ends their own song, and only that song', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    change((r) => {
      const res = stopMySong(r, A, ctx());
      if (!res.ok) throw new Error(res.error);
      return res.room;
    });
    await advance(0);
    expect(room().control).toBeNull();
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);

    // A late request for the first song must not cut B's song.
    change((r) => ({ ...r, control: { cmd: 'skip', itemId: 'gone', seq: r.rev + 1, by: 'A' }, rev: r.rev + 1 }));
    await advance(0);
    expect(room().control).toBeNull();
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
  });

  it('pauses where the player is, and resumes', async () => {
    queueSongs('A:v1');
    await startController();
    await advance(5_000);
    player.position = 73.5;
    ask({ cmd: 'pause' });
    await advance(0);
    expect(player.state).toBe('paused');
    expect(room().now).toMatchObject({ state: 'paused', offsetSec: 73.5 });
    expect(room().control).toBeNull();

    ask({ cmd: 'resume' });
    await advance(0);
    expect(player.state).toBe('playing');
    expect(room().now).toMatchObject({ state: 'playing', offsetSec: 73.5 });
  });

  it('seeks the player', async () => {
    queueSongs('A:v1');
    await startController();
    await advance(5_000);
    ask({ cmd: 'seek', arg: 120 });
    await advance(0);
    expect(player.position).toBe(120);
    expect(room().now).toMatchObject({ state: 'playing', offsetSec: 120 });
  });

  it('does not reload the video when pausing or resuming', async () => {
    queueSongs('A:v1');
    await startController();
    await advance(5_000);
    ask({ cmd: 'pause' });
    await advance(0);
    ask({ cmd: 'resume' });
    await advance(0);
    expect(player.loads).toHaveLength(1);
  });
});

describe('a Stage that reloads mid-song', () => {
  it('loads the video again at the right position', async () => {
    queueSongs('A:v1');
    const first = createFakePlayer();
    await startController(first);
    await advance(5_000); // playing from t=0
    controller.dispose();

    await advance(65_000); // the TV was reloading for a minute
    const second = createFakePlayer();
    await startController(second);
    expect(second.loads).toHaveLength(1);
    expect(second.loads[0]!.videoId).toBe('v1');
    expect(second.loads[0]!.startSec).toBeCloseTo(65, 0);
  });

  it('loads a paused song and leaves it paused', async () => {
    queueSongs('A:v1');
    await startController();
    await advance(5_000);
    player.position = 30;
    change((r) => {
      const res = sendControl(r, HOST, { cmd: 'pause' }, ctx());
      if (!res.ok) throw new Error(res.error);
      return res.room;
    });
    await advance(0);
    controller.dispose();

    const second = createFakePlayer();
    await startController(second);
    expect(second.loads).toEqual([{ videoId: 'v1', startSec: 30 }]);
    expect(second.state).toBe('paused');
  });
});

describe('autoplay blocked', () => {
  it('tells the screen, and clears when playback resumes', async () => {
    queueSongs('A:v1');
    await startController();
    await advance(5_000);
    const seen: boolean[] = [];
    controller.subscribe((s) => seen.push(s.autoplayBlocked));
    player.emit.autoplayBlocked();
    expect(controller.status.autoplayBlocked).toBe(true);
    controller.resumePlayback();
    expect(player.state).toBe('playing');
    expect(controller.status.autoplayBlocked).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it('waits for the tap and does not skip the song, however long it takes', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.emit.buffering();
    player.emit.autoplayBlocked(); // the browser refused to start the video
    await advance(60 * 60_000); // nobody taps for an hour
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']);
    expect(controller.status.autoplayBlocked).toBe(true);
    expect(controller.log.at(-1)!.text).toBe('autoplay blocked');
    controller.resumePlayback();
    expect(controller.log.at(-1)!.text).toBe('tap to resume');
    expect(player.state).toBe('playing');
  });

  it('forgets the block when the next song loads', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.emit.autoplayBlocked();
    change((r) => {
      const res = sendControl(r, HOST, { cmd: 'skip' }, ctx());
      if (!res.ok) throw new Error(res.error);
      return res.room;
    });
    await advance(100); // the skip is applied and v2's Next up card starts
    await advance(6_000); // the card ends and v2 loads
    expect(controller.status.autoplayBlocked).toBe(false);
  });
});

describe('a video that says nothing', () => {
  // An ad is silent to us: YouTube sends no "playing" while it runs, and one lasted 7 minutes.
  // Stage never skips on silence; a video that cannot play reports an error, and the host can Skip.
  it('is never skipped for being quiet, however long', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    await advance(3 * 60 * 60_000); // three hours without a word from the player
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']);
    expect(player.loads).toEqual([{ videoId: 'v1', startSec: 0 }]); // and never reloaded
  });

  it('still moves on at once when the video reports an error', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.emit.error(150);
    await advance(0);
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
  });

  it('ends the song when the player says ended, wherever it is, even early', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.position = 15; // an ad of 15 seconds, or the video really stopped: Stage cannot tell
    player.emit.ended();
    await advance(0);
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
  });
});

describe('a stuck room', () => {
  it('recovers when a song is marked as playing but is not first in the queue', async () => {
    queueSongs('A:v1', 'B:v2');
    change((r) => {
      const started = startNext(r, HOST, ctx());
      if (!started.ok) throw new Error(started.error);
      return { ...started.room, now: { ...started.room.now!, itemId: 'ghost' } };
    });
    await startController();
    await advance(0);
    expect(room().now).toMatchObject({ state: 'next-up' });
    expect(room().now!.itemId).toBe(room().queue[0]!.id);
  });
});

describe('dispose', () => {
  it('stops reacting to the room and the player', async () => {
    queueSongs('A:v1');
    await startController();
    controller.dispose();
    await advance(60_000);
    expect(room().now).toMatchObject({ state: 'next-up' });
    expect(player.loads).toEqual([]);
  });
});

describe('the event log (for /stage?debug=1)', () => {
  const texts = () => controller.log.map((e) => e.text);

  it('records what the player said, in order, with seconds since the song loaded', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    await advance(12_000);
    player.emit.buffering();
    player.position = 12;
    player.emit.playing();
    expect(texts()[0]).toMatch(/load .*v1/);
    expect(texts().slice(-2)).toEqual(['buffering', 'playing at 12s']);
    expect(controller.log.at(-1)!.sec).toBe(12);
  });

  it('records an ended event with where the player was', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.position = 199;
    player.emit.ended();
    expect(texts().at(-1)).toBe('ended at 199s');
  });

  it('keeps only the last 20 lines', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    for (let i = 0; i < 40; i++) player.emit.buffering();
    expect(controller.log.length).toBeLessThanOrEqual(20);
  });

  it('tells a listener each time a line is added', async () => {
    queueSongs('A:v1');
    await startController();
    const seen: number[] = [];
    const stop = controller.onLog((log) => seen.push(log.length));
    player.emit.buffering();
    player.emit.playing();
    stop();
    player.emit.buffering();
    expect(seen).toEqual([seen[0], seen[0]! + 1]);
  });
});
