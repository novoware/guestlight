// @vitest-environment node
import { CARD_SEC } from './eta';
import type { QueueItem, Room } from './model';
import { desiredPlayback, nextStageAction } from './stage';

const T0 = 1_000_000;
const item = (id: string): QueueItem => ({ id, songId: `vid-${id}`, singerUid: 'A', addedAt: 0, source: 'library' });

function room(queue: QueueItem[], now: Room['now'], control: Room['control'] = null): Room {
  return {
    code: 'BCDF',
    hostUid: 'host',
    libraryVersion: 1,
    singers: {},
    queue,
    counts: {},
    history: [],
    now,
    control,
    settings: { rotation: 'round-robin', maxPerGuest: 10, open: false },
    banned: [],
    started: true,
    rev: 1,
    expiresAt: 0,
  };
}
const on = (itemId: string, state: 'playing' | 'paused' | 'next-up', startedAt = T0, offsetSec = 0): Room['now'] => ({
  itemId,
  state,
  startedAt,
  offsetSec,
});

describe('nextStageAction', () => {
  it('waits when there is nothing to do', () => {
    expect(nextStageAction(room([], null), T0)).toEqual({ type: 'wait' });
  });

  it('starts the next song when songs are waiting and nothing is on', () => {
    expect(nextStageAction(room([item('a')], null), T0)).toEqual({ type: 'start-next' });
  });

  it('keeps the Next up card up for 5 seconds, then begins playing', () => {
    const r = room([item('a')], on('a', 'next-up'));
    const due = T0 + CARD_SEC * 1000;
    expect(nextStageAction(r, T0 + 1_000)).toEqual({ type: 'wait', untilMs: due });
    expect(nextStageAction(r, due - 1)).toEqual({ type: 'wait', untilMs: due });
    expect(nextStageAction(r, due)).toEqual({ type: 'begin-playing' });
    expect(nextStageAction(r, due + 30_000)).toEqual({ type: 'begin-playing' });
  });

  it('leaves a playing or paused song alone: the player events drive the next step', () => {
    expect(nextStageAction(room([item('a')], on('a', 'playing')), T0 + 99_000)).toEqual({ type: 'wait' });
    expect(nextStageAction(room([item('a')], on('a', 'paused')), T0 + 99_000)).toEqual({ type: 'wait' });
  });

  it("carries out the host phone's command first", () => {
    const control = { cmd: 'skip' as const, seq: 2, by: 'host' };
    expect(nextStageAction(room([item('a')], on('a', 'playing'), control), T0)).toEqual({ type: 'apply-control' });
    expect(nextStageAction(room([item('a')], null, control), T0)).toEqual({ type: 'apply-control' });
  });

  it('recovers when the song marked as playing is not first in the queue, or the queue is empty', () => {
    expect(nextStageAction(room([item('b')], on('a', 'playing')), T0)).toEqual({ type: 'recover' });
    expect(nextStageAction(room([], on('a', 'playing')), T0)).toEqual({ type: 'recover' });
  });
});

describe('desiredPlayback', () => {
  it('is nothing while no song is on, or during the Next up card', () => {
    expect(desiredPlayback(room([item('a')], null), T0)).toBeNull();
    expect(desiredPlayback(room([item('a')], on('a', 'next-up')), T0)).toBeNull();
  });

  it('plays from the start when the song has just begun', () => {
    const d = desiredPlayback(room([item('a'), item('b')], on('a', 'playing')), T0);
    expect(d).toEqual({ item: item('a'), startSec: 0, paused: false });
  });

  it('works out where the song should be, for a Stage that reloaded mid-song', () => {
    const d = desiredPlayback(room([item('a')], on('a', 'playing', T0, 10)), T0 + 65_000);
    expect(d!.startSec).toBe(75);
    expect(d!.paused).toBe(false);
  });

  it('holds still at the paused position', () => {
    const d = desiredPlayback(room([item('a')], on('a', 'paused', T0, 42)), T0 + 500_000);
    expect(d).toEqual({ item: item('a'), startSec: 42, paused: true });
  });

  it('is nothing when the song marked as playing is not first in the queue', () => {
    expect(desiredPlayback(room([item('b')], on('a', 'playing')), T0)).toBeNull();
  });
});
