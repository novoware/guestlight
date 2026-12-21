// Where a new song goes in the Now Playing queue.
//
// Round-robin rule: nobody gets a second turn before everyone queued has had one.
// A new song goes after the singer's last queued song and after the first song of every
// other singer still waiting behind it. A singer with nothing queued counts as having no
// last song, so they slot in after the first song of each waiting singer.
//
// The first `locked` items are never displaced. Pass 1 while a song is playing or on the
// Next up card: that song stays first and still counts as its singer's song.

import type { QueueItem, Rotation } from './model';

export function insertIndex(
  queue: readonly QueueItem[],
  singerUid: string,
  rotation: Rotation,
  locked = 0,
): number {
  if (rotation === 'fifo') return queue.length;

  let last = -1;
  queue.forEach((item, i) => {
    if (item.singerUid === singerUid) last = i;
  });

  let index = last + 1;
  const seen = new Set<string>();
  for (let i = last + 1; i < queue.length; i++) {
    const uid = queue[i]!.singerUid;
    if (!seen.has(uid)) {
      seen.add(uid);
      index = i + 1;
    }
  }
  return Math.min(Math.max(index, locked), queue.length);
}

export function insertItem(
  queue: readonly QueueItem[],
  item: QueueItem,
  rotation: Rotation,
  locked = 0,
): QueueItem[] {
  const at = insertIndex(queue, item.singerUid, rotation, locked);
  return [...queue.slice(0, at), item, ...queue.slice(at)];
}

// How many items at the front of the queue are locked: the song on now, if there is one.
export function lockedCount(queue: readonly QueueItem[], nowItemId: string | null): number {
  return nowItemId !== null && queue[0]?.id === nowItemId ? 1 : 0;
}
