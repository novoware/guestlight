// What Stage should do, decided from the room alone. Stage runs the player and carries these
// out; keeping the decisions here means they are tested without a browser or a YouTube player.

import { CARD_SEC } from './eta';
import type { QueueItem, Room } from './model';

export type StageAction =
  | { type: 'apply-control' } // the host's phone asked for something
  | { type: 'start-next' } // put the first song on the Next up card
  | { type: 'begin-playing' } // the card is over: start the video
  | { type: 'recover' } // the room says a song is on that is not first in the queue
  | { type: 'wait'; untilMs?: number }; // nothing yet; check again at untilMs, or when the room changes

function currentItem(room: Room): QueueItem | null {
  const first = room.queue[0];
  return room.now && first && first.id === room.now.itemId ? first : null;
}

export function nextStageAction(room: Room, nowMs: number): StageAction {
  if (room.control) return { type: 'apply-control' };

  if (!room.now) return room.queue.length > 0 ? { type: 'start-next' } : { type: 'wait' };
  if (!currentItem(room)) return { type: 'recover' };

  if (room.now.state === 'next-up') {
    const dueMs = room.now.startedAt + CARD_SEC * 1000;
    return nowMs >= dueMs ? { type: 'begin-playing' } : { type: 'wait', untilMs: dueMs };
  }
  return { type: 'wait' }; // playing or paused: the player's events drive what happens next
}

export interface DesiredPlayback {
  item: QueueItem;
  startSec: number;
  paused: boolean;
}

// What the player should be doing right now, or null if it should be idle.
export function desiredPlayback(room: Room, nowMs: number): DesiredPlayback | null {
  const item = currentItem(room);
  const now = room.now;
  if (!item || !now || now.state === 'next-up') return null;
  if (now.state === 'paused') return { item, startSec: now.offsetSec, paused: true };
  return { item, startSec: now.offsetSec + (nowMs - now.startedAt) / 1000, paused: false };
}
