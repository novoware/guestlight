import { useMemo, useState } from 'react';
import type { Room, Song } from '../../core/model';
import type { RoomActions } from './useRoomActions';

// "Added" shows at once; the next room snapshot confirms it (or the message says why not).
export function useAdding(room: Room, uid: string, actions: RoomActions) {
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());
  const mine = useMemo(() => new Set(room.queue.filter((i) => i.singerUid === uid).map((i) => i.songId)), [room.queue, uid]);

  const add = async (song: Song) => {
    setAdding((s) => new Set(s).add(song.id));
    await actions.add(song);
    setAdding((s) => {
      const next = new Set(s);
      next.delete(song.id);
      return next;
    });
  };
  return { isAdded: (song: Song) => adding.has(song.id) || mine.has(song.id), add };
}
