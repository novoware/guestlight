import { addSong, joinRoom, sendControl, startNext, stopMySong, type Context } from '../../core/commands';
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

async function startController(p: FakePlayer = player) {
  controller = new StageController({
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

describe('commands from the host phone', () => {
  const ask = (cmd: Parameters<typeof sendControl>[2]) => change((r) => {
    const res = sendControl(r, HOST, cmd, ctx());
    if (!res.ok) throw new Error(res.error);
    return res.room;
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

describe('a stuck video (watchdog)', () => {
  async function playing() {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
  }

  it('does nothing when the video starts playing in time', async () => {
    await playing();
    await advance(15_000);
    player.emit.playing();
    await advance(60_000);
    expect(player.loads).toHaveLength(1);
    expect(room().queue).toHaveLength(2);
  });

  it('reloads the video once after 20 seconds without playing, then skips it', async () => {
    await playing();
    player.position = 12;
    await advance(19_900);
    expect(player.loads).toHaveLength(1);
    await advance(200);
    expect(player.loads).toEqual([
      { videoId: 'v1', startSec: 0 },
      { videoId: 'v1', startSec: 12 },
    ]);
    expect(room().queue).toHaveLength(2);

    await advance(20_100);
    expect(room().history).toEqual([]);
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
  });

  it('is calmed by a buffering song that then plays', async () => {
    await playing();
    player.emit.buffering();
    await advance(10_000);
    player.emit.playing();
    await advance(60_000);
    expect(player.loads).toHaveLength(1);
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
