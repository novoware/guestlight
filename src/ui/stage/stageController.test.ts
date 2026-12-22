import { addSong, joinRoom, sendControl, startNext, stopMySong, type Context } from '../../core/commands';
import type { Room } from '../../core/model';
import { createFakePlayer, type FakePlayer } from '../../adapters/fake-player';
import { createFakeAuth } from '../../test/fakeAuth';
import { createMemoryRoomSync, type MemoryRoomSync } from '../../test/memoryRoom';
import { ENDED_CONFIRM_MS, STALL_MS, StageController } from './stageController';

const HOST = { uid: 'host', isHost: true };
const A = { uid: 'A', isHost: false };
const B = { uid: 'B', isHost: false };

let sync: MemoryRoomSync;
let player: FakePlayer;
let controller: StageController;
let code: string;
let durations: Record<string, number> = {}; // known song lengths, by video id (none by default)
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
    durationSec: (item) => durations[item.songId],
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
  durations = {};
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

  it('waits out a long ad without reloading the video, which would restart the ad', async () => {
    await playing();
    await advance(7 * 60_000); // a seven-minute ad: YouTube says nothing at all
    expect(player.loads).toEqual([{ videoId: 'v1', startSec: 0 }]);
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']);
    player.emit.playing(); // the song starts after the ad
    await advance(STALL_MS * 2);
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']);
  });

  it('gives up on a video that shows no sign of playing for ten minutes, and skips it', async () => {
    await playing();
    await advance(STALL_MS - 100);
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']);
    await advance(200);
    expect(room().history).toEqual([]);
    expect(room().queue.map((q) => q.songId)).toEqual(['v2']);
    expect(player.loads.filter((l) => l.videoId === 'v1')).toHaveLength(1); // never reloaded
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

  it('waits for the tap and does not skip the song, however long it takes', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.emit.buffering();
    player.emit.autoplayBlocked(); // the browser refused to start the video
    await advance(STALL_MS * 3); // nobody taps for six minutes
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']);
    expect(controller.status.autoplayBlocked).toBe(true);
    expect(controller.log.at(-1)!.text).toBe('autoplay blocked');
  });

  it('plays after the tap, and still gives up on a video that then shows no sign of playing', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.emit.autoplayBlocked();
    await advance(60_000);
    controller.resumePlayback();
    expect(controller.log.at(-1)!.text).toBe('tap to resume');
    player.emit.playing();
    await advance(STALL_MS * 2);
    expect(room().queue.map((q) => q.songId)).toEqual(['v1', 'v2']); // playing, so no watchdog

    // A second song that is tapped but never plays is skipped as before.
    player.position = 199;
    player.emit.ended();
    await advance(5_000);
    player.emit.autoplayBlocked();
    controller.resumePlayback();
    await advance(STALL_MS + 100);
    expect(room().queue).toHaveLength(0);
  });

  it('forgets the block when the next song loads, so it does not hide a real stall', async () => {
    durations = { v1: 200, v2: 180 };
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
    await advance(STALL_MS + 100); // v2 never plays and nobody was blocked: skipped
    expect(room().queue).toHaveLength(0);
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

describe('ads that look like the song ending', () => {
  beforeEach(() => {
    durations = { v1: 200, v2: 180 };
  });
  const queued = () => room().queue.map((q) => q.songId);

  async function startFirstSong() {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000); // the Next up card, then v1 plays
  }

  it('ignores an ended event that arrives early when the video carries on playing', async () => {
    await startFirstSong();
    player.position = 15; // an ad of 15 seconds just finished
    player.emit.ended();
    await advance(1_000);
    player.emit.playing(); // the song itself starts
    await advance(ENDED_CONFIRM_MS * 2);
    expect(queued()).toEqual(['v1', 'v2']);
    expect(player.loads).toEqual([{ videoId: 'v1', startSec: 0 }]); // not reloaded, not replaced
  });

  it('still ends the song at its real end afterwards', async () => {
    await startFirstSong();
    player.position = 15;
    player.emit.ended();
    player.emit.playing();
    await advance(1_000);
    player.position = 199;
    player.emit.ended();
    await advance(0);
    expect(queued()).toEqual(['v2']);
    expect(room().history.map((h) => h.songId)).toEqual(['v1']);
  });

  it('counts buffering after an early ended as the video carrying on', async () => {
    await startFirstSong();
    player.position = 15;
    player.emit.ended();
    await advance(500);
    player.emit.buffering();
    await advance(ENDED_CONFIRM_MS);
    expect(queued()).toEqual(['v1', 'v2']);
  });

  it('waits through a pair of ads: an early ended, then a long silence, then the song', async () => {
    await startFirstSong();
    player.position = 15; // the first ad ended
    player.emit.ended();
    await advance(25_000); // the second ad is still playing, with no events
    expect(queued()).toEqual(['v1', 'v2']);
    player.emit.buffering();
    player.emit.playing();
    await advance(STALL_MS * 2);
    expect(queued()).toEqual(['v1', 'v2']);
  });

  it('moves on if nothing plays after an early ended, since the video really stopped', async () => {
    await startFirstSong();
    player.position = 40;
    player.emit.ended();
    await advance(ENDED_CONFIRM_MS - 100);
    expect(queued()).toEqual(['v1', 'v2']); // still waiting
    await advance(200);
    expect(queued()).toEqual(['v2']);
  });

  it('accepts an ended at the real end at once, within a few seconds of the length', async () => {
    await startFirstSong();
    player.position = 195;
    player.emit.ended();
    await advance(0);
    expect(queued()).toEqual(['v2']);
  });

  it('does not let a late check end the next song after the host skipped', async () => {
    await startFirstSong();
    player.position = 15;
    player.emit.ended();
    await advance(1_000);
    change((r) => {
      const res = sendControl(r, HOST, { cmd: 'skip' }, ctx());
      if (!res.ok) throw new Error(res.error);
      return res.room;
    });
    await advance(0);
    expect(queued()).toEqual(['v2']);
    await advance(5_000 + ENDED_CONFIRM_MS * 2); // v2 plays through the old check's deadline
    expect(queued()).toEqual(['v2']);
  });

  it('keeps the old behavior for a song whose length is not known', async () => {
    durations = {};
    await startFirstSong();
    player.position = 15;
    player.emit.ended();
    await advance(0);
    expect(queued()).toEqual(['v2']);
  });
});

describe('the event log (for /stage?debug=1)', () => {
  beforeEach(() => {
    durations = { v1: 200, v2: 180 };
  });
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

  it('says why an ended event was believed or doubted', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    player.position = 15;
    player.emit.ended();
    expect(texts().at(-1)).toBe(`ended at 15s of 200s: doubted, waiting ${ENDED_CONFIRM_MS / 1000}s for the video to carry on`);
    player.emit.playing();
    expect(texts().at(-1)).toBe('playing at 15s');
    player.position = 199;
    player.emit.ended();
    expect(texts().at(-1)).toBe('ended at 199s of 200s: song over');
  });

  it('says when it gave up on a silent video, and keeps only the last 20 lines', async () => {
    queueSongs('A:v1', 'B:v2');
    await startController();
    await advance(5_000);
    await advance(STALL_MS + 100);
    expect(texts().some((t) => t.includes('no sign of playing'))).toBe(true);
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
