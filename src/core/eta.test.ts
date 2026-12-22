// @vitest-environment node
import { CARD_SEC, OFFLINE_GRACE_MS, isStageOffline, etaLabel, itemTimings, ordinal, placeInLine } from './eta';
import type { QueueItem, Room } from './model';

const T0 = 1_000_000;
const item = (id: string, singerUid = 'A'): QueueItem => ({
  id,
  songId: id,
  singerUid,
  addedAt: 0,
  source: 'library',
});
const DURATIONS: Record<string, number> = { a: 200, b: 180, c: 240, d: 100 };
const duration = (i: QueueItem) => DURATIONS[i.id]!;

function room(queue: QueueItem[], now: Room['now']): Room {
  return {
    code: 'BCDF',
    hostUid: 'host',
    libraryVersion: 1,
    singers: {},
    queue,
    counts: {},
    history: [],
    now,
    control: null,
    settings: { rotation: 'round-robin', maxPerGuest: 10, open: false },
    banned: [],
    started: true,
    rev: 1,
    expiresAt: 0,
  };
}

const playing = (itemId: string, startedAt: number, offsetSec = 0): Room['now'] => ({
  itemId,
  state: 'playing',
  startedAt,
  offsetSec,
});

describe('itemTimings', () => {
  it('numbers places from 1 and gives the playing song a start time of 0', () => {
    const r = room([item('a'), item('b')], playing('a', T0));
    const t = itemTimings(r, duration, T0);
    expect(t.get('a')).toEqual({ place: 1, startsInSec: 0 });
    expect(t.get('b')!.place).toBe(2);
  });

  it('starts the next song when the current one ends, plus the Next up card', () => {
    const r = room([item('a'), item('b'), item('c')], playing('a', T0));
    // 30 s into a 200 s song: 170 s left, then a 5 s card, then b starts.
    const t = itemTimings(r, duration, T0 + 30_000);
    expect(t.get('b')!.startsInSec).toBe(170 + CARD_SEC);
    // c starts after b (180 s) and another card.
    expect(t.get('c')!.startsInSec).toBe(170 + CARD_SEC + 180 + CARD_SEC);
  });

  it('counts time already played before a pause or seek (offsetSec)', () => {
    const r = room([item('a'), item('b')], playing('a', T0, 100));
    expect(itemTimings(r, duration, T0 + 20_000).get('b')!.startsInSec).toBe(80 + CARD_SEC);
  });

  it('holds still while paused', () => {
    const paused: Room['now'] = { itemId: 'a', state: 'paused', startedAt: T0, offsetSec: 50 };
    const r = room([item('a'), item('b')], paused);
    expect(itemTimings(r, duration, T0 + 999_000).get('b')!.startsInSec).toBe(150 + CARD_SEC);
  });

  it('counts the Next up card as time before the song starts', () => {
    const next: Room['now'] = { itemId: 'a', state: 'next-up', startedAt: T0, offsetSec: 0 };
    const r = room([item('a'), item('b')], next);
    // 2 s into the 5 s card: 3 s of card + 200 s song, then b's card.
    const t = itemTimings(r, duration, T0 + 2_000);
    expect(t.get('a')!.startsInSec).toBe(3);
    expect(t.get('b')!.startsInSec).toBe(3 + 200 + CARD_SEC);
  });

  it('never goes negative when the song is overdue', () => {
    const r = room([item('a'), item('b')], playing('a', T0));
    expect(itemTimings(r, duration, T0 + 900_000).get('b')!.startsInSec).toBe(CARD_SEC);
  });

  it('starts the first song after one card when nothing is on yet', () => {
    const r = room([item('a'), item('b')], null);
    const t = itemTimings(r, duration, T0);
    expect(t.get('a')).toEqual({ place: 1, startsInSec: CARD_SEC });
    expect(t.get('b')!.startsInSec).toBe(CARD_SEC + 200 + CARD_SEC);
  });

  it('is empty for an empty queue', () => {
    expect(itemTimings(room([], null), duration, T0).size).toBe(0);
  });
});

describe('isStageOffline', () => {
  const r = (now: Room['now']) => room([item('a')], now);
  const end = T0 + 200_000; // a plays 200 s from T0

  it('is false while a song is within its time', () => {
    expect(isStageOffline(r(playing('a', T0)), duration, T0 + 100_000)).toBe(false);
  });

  it('is false just after the song should have ended, within the grace period', () => {
    expect(isStageOffline(r(playing('a', T0)), duration, end + OFFLINE_GRACE_MS)).toBe(false);
  });

  it('is true once a song is more than 60 s past its end and nothing moved', () => {
    expect(OFFLINE_GRACE_MS).toBe(60_000);
    expect(isStageOffline(r(playing('a', T0)), duration, end + OFFLINE_GRACE_MS + 1)).toBe(true);
  });

  it('allows for time already played before the start mark', () => {
    // 150 s already played at T0: only 50 s left.
    expect(isStageOffline(r(playing('a', T0, 150)), duration, T0 + 50_000 + OFFLINE_GRACE_MS + 1)).toBe(true);
    expect(isStageOffline(r(playing('a', T0, 150)), duration, T0 + 50_000 + OFFLINE_GRACE_MS)).toBe(false);
  });

  it('is never true while paused or with nothing on', () => {
    const paused: Room['now'] = { itemId: 'a', state: 'paused', startedAt: T0, offsetSec: 10 };
    expect(isStageOffline(r(paused), duration, T0 + 99_999_999)).toBe(false);
    expect(isStageOffline(r(null), duration, T0 + 99_999_999)).toBe(false);
  });

  it('is true when the Next up card has been stuck for over a minute', () => {
    const next: Room['now'] = { itemId: 'a', state: 'next-up', startedAt: T0, offsetSec: 0 };
    expect(isStageOffline(r(next), duration, T0 + CARD_SEC * 1000 + OFFLINE_GRACE_MS)).toBe(false);
    expect(isStageOffline(r(next), duration, T0 + CARD_SEC * 1000 + OFFLINE_GRACE_MS + 1)).toBe(true);
  });
});

describe('placeInLine', () => {
  it('finds the singer\'s next song, its place and when it starts', () => {
    const r = room([item('a', 'A'), item('b', 'B'), item('c', 'C')], playing('a', T0));
    const mine = placeInLine(r, 'B', duration, T0 + 30_000);
    expect(mine.queued).toBe(1);
    expect(mine.next).toEqual({ itemId: 'b', place: 2, startsInSec: 170 + CARD_SEC });
  });

  it('picks the earliest of several songs and counts them all', () => {
    const r = room([item('a', 'A'), item('b', 'B'), item('c', 'A')], playing('a', T0));
    const mine = placeInLine(r, 'A', duration, T0);
    expect(mine.queued).toBe(2);
    expect(mine.next).toMatchObject({ itemId: 'a', place: 1, startsInSec: 0 });
  });

  it('says there is nothing when the singer has no songs queued', () => {
    const r = room([item('a', 'A')], playing('a', T0));
    expect(placeInLine(r, 'Z', duration, T0)).toEqual({ queued: 0, next: null });
  });
});

describe('ordinal', () => {
  it('writes 1st, 2nd, 3rd, 4th and the teens correctly', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 112].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '112th',
    ]);
  });
});

describe('etaLabel', () => {
  it('says now, under a minute, or about N minutes', () => {
    expect(etaLabel(0)).toBe('now');
    expect(etaLabel(20)).toBe('in under a minute');
    expect(etaLabel(60)).toBe('in about 1 min');
    expect(etaLabel(14 * 60 + 20)).toBe('in about 14 min');
    expect(etaLabel(14 * 60 + 40)).toBe('in about 15 min');
  });
});
