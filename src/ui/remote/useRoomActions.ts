import { useCallback, useState } from 'react';
import {
  addSong,
  banGuest,
  joinRoom,
  removeItem,
  reorder,
  sendControl,
  singAgain,
  stopMySong,
  unbanGuest,
  updateSettings,
  type CommandError,
} from '../../core/commands';
import type { Room, RoomSettings, Song } from '../../core/model';
import type { RunError } from '../../ports/RoomSync';
import { usePorts } from '../ports';
import type { Profile } from './profile';

export function describeFailure(error: CommandError | RunError, room: Room | null): string {
  switch (error) {
    case 'limit-reached':
      return `You can have ${room?.settings.maxPerGuest ?? 'a few'} songs in the list at once. Wait for one to play.`;
    case 'links-off':
      return 'The host has turned off adding songs by link.';
    case 'already-queued':
      return 'You already have that song in the list.';
    case 'banned':
    case 'forbidden':
      return 'The host has not allowed that.';
    case 'not-found':
      return 'That song has already moved on.';
    case 'is-playing':
      return 'That song is playing right now.';
    case 'invalid-index':
      return 'It cannot move there.';
    case 'nothing-playing':
      return 'Nothing is playing yet.';
    case 'offline':
      return 'You are offline. Try again when you are back.';
    case 'conflict':
    case 'denied':
      return 'The party is busy. Try again.';
    case 'no-such-room':
      return 'This party has ended.';
    default:
      return 'Something went wrong. Try again.';
  }
}

// Everything a guest (or the host's phone) can do to the room. Each action returns true when it
// worked; when it did not, `message` says why in plain words.
export function useRoomActions(code: string, room: Room | null) {
  const { sync } = usePorts();
  const [message, setMessage] = useState<string | null>(null);

  const act = useCallback(
    async (command: Parameters<typeof sync.run>[1]): Promise<boolean> => {
      const result = await sync.run(code, command);
      if (result.ok) {
        setMessage(null);
        return true;
      }
      setMessage(describeFailure(result.error, room));
      return false;
    },
    [sync, code, room],
  );

  return {
    message,
    dismiss: () => setMessage(null),
    add: (song: Song) => act((r, ctx, actor) => addSong(r, actor, { songId: song.id, source: 'library' }, ctx)),
    addLink: (videoId: string, meta: { title: string; channel: string }) =>
      act((r, ctx, actor) => addSong(r, actor, { songId: videoId, source: 'link', meta }, ctx)),
    remove: (itemId: string) => act((r, ctx, actor) => removeItem(r, actor, itemId, ctx)),
    move: (itemId: string, toIndex: number) => act((r, ctx, actor) => reorder(r, actor, itemId, toIndex, ctx)),
    singAgain: (songId: string) =>
      act((r, ctx, actor) => singAgain(r, actor, songId, { source: 'library' }, ctx)),
    stopMySong: () => act((r, ctx, actor) => stopMySong(r, actor, ctx)),
    control: (cmd: 'pause' | 'resume' | 'skip') => act((r, ctx, actor) => sendControl(r, actor, { cmd }, ctx)),
    changeSettings: (patch: Partial<RoomSettings>) => act((r, ctx, actor) => updateSettings(r, actor, patch, ctx)),
    ban: (uid: string) => act((r, ctx, actor) => banGuest(r, actor, uid, ctx)),
    unban: (uid: string) => act((r, ctx, actor) => unbanGuest(r, actor, uid, ctx)),
    updateProfile: (uid: string, profile: Profile) => act((r, ctx) => joinRoom(r, uid, profile, ctx)),
  };
}

export type RoomActions = ReturnType<typeof useRoomActions>;
