// Place in line, time until a song starts, and the "Stage is offline" check.
// Phones compute all of this from the room document: Stage writes no progress ticks.

import type { QueueItem, Room } from './model';

export const CARD_SEC = 5; // the "Next up" card shown before each song
export const OFFLINE_GRACE_MS = 60_000;

export interface Timing {
  place: number; // 1-based position in Now Playing
  startsInSec: number; // 0 for the song playing now
}

function currentNow(room: Room): NonNullable<Room['now']> | null {
  return room.now && room.queue[0]?.id === room.now.itemId ? room.now : null;
}

export function itemTimings(
  room: Room,
  durationSec: (item: QueueItem) => number,
  nowMs: number,
): Map<string, Timing> {
  const timings = new Map<string, Timing>();
  const now = currentNow(room);
  let endsAt = 0; // seconds from now until the previous song ends

  room.queue.forEach((item, i) => {
    let startsInSec: number;
    if (i === 0 && now) {
      const sinceStart = (nowMs - now.startedAt) / 1000;
      if (now.state === 'next-up') {
        startsInSec = Math.max(0, CARD_SEC - sinceStart);
        endsAt = startsInSec + durationSec(item);
      } else {
        const played = now.state === 'paused' ? now.offsetSec : now.offsetSec + sinceStart;
        startsInSec = 0;
        endsAt = Math.max(0, durationSec(item) - played);
      }
    } else {
      startsInSec = (i === 0 ? 0 : endsAt) + CARD_SEC;
      endsAt = startsInSec + durationSec(item);
    }
    timings.set(item.id, { place: i + 1, startsInSec });
  });
  return timings;
}

export interface Place {
  queued: number; // how many of the singer's songs are in Now Playing
  next: { itemId: string; place: number; startsInSec: number } | null; // their earliest one
}

// "You're 4th, about 14 min" for one guest.
export function placeInLine(
  room: Room,
  uid: string,
  durationSec: (item: QueueItem) => number,
  nowMs: number,
): Place {
  const timings = itemTimings(room, durationSec, nowMs);
  const mine = room.queue.filter((item) => item.singerUid === uid);
  const first = mine[0];
  const timing = first && timings.get(first.id);
  return {
    queued: mine.length,
    next: first && timing ? { itemId: first.id, place: timing.place, startsInSec: timing.startsInSec } : null,
  };
}

// A song should have ended more than a minute ago (or the card has been up that long) and
// the room has not moved on: Stage has probably closed or lost its connection.
export function isStageOffline(room: Room, durationSec: (item: QueueItem) => number, nowMs: number): boolean {
  const now = currentNow(room);
  const current = room.queue[0];
  if (!now || !current) return false;
  if (now.state === 'paused') return false;
  const dueMs =
    now.state === 'next-up'
      ? now.startedAt + CARD_SEC * 1000
      : now.startedAt + (durationSec(current) - now.offsetSec) * 1000;
  return nowMs > dueMs + OFFLINE_GRACE_MS;
}

export function ordinal(n: number): string {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

export function etaLabel(startsInSec: number): string {
  if (startsInSec <= 0) return 'now';
  if (startsInSec < 60) return 'in under a minute';
  return `in about ${Math.round(startsInSec / 60)} min`;
}
