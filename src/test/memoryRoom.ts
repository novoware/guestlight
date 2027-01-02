// An in-memory RoomSync for tests: the real core commands, applied one after another, with
// listeners told after each change. No Firebase, no network.

import { createRoom as newRoom, joinRoom, type Context } from '../core/commands';
import type { Room } from '../core/model';
import type { Auth } from '../ports/Auth';
import { NotAllowedToHostError, type CreatedRoom, type RoomCommand, type RoomSync } from '../ports/RoomSync';

export interface MemoryRoomSync extends RoomSync {
  get(code: string): Room | undefined;
  set(room: Room): void; // change the room from outside, as another device would
  clock: { now: number };
}

export function createMemoryRoomSync(
  auth: Auth,
  options: { start?: number; now?: () => number; canHost?: boolean } = {},
): MemoryRoomSync {
  const rooms = new Map<string, Room>();
  const listeners = new Map<string, Set<(room: Room | null) => void>>();
  const clock = { now: options.start ?? 1_000_000 };
  const time = options.now ?? (() => clock.now);
  let ids = 0;
  const notify = (code: string) => listeners.get(code)?.forEach((l) => l(rooms.get(code) ?? null));
  const ctx = (): Context => ({ now: time(), newId: () => `item${++ids}` });

  return {
    clock,
    get: (code) => rooms.get(code),
    set(room) {
      rooms.set(room.code, room);
      notify(room.code);
    },

    async createRoom(): Promise<CreatedRoom> {
      const user = auth.current();
      if (!user?.isHost) throw new Error('Only a host signed in with Google can create a room');
      if (options.canHost === false) throw new NotAllowedToHostError();
      const code = 'BCDF';
      const room = newRoom(code, user.uid, ctx());
      rooms.set(code, room);
      notify(code);
      return { code, joinKey: 'ABCDEFGH', room };
    },

    watch(code, onRoom) {
      const set = listeners.get(code) ?? new Set();
      listeners.set(code, set);
      set.add(onRoom);
      queueMicrotask(() => onRoom(rooms.get(code) ?? null));
      return () => set.delete(onRoom);
    },

    async join(code, _key, profile) {
      const user = auth.current();
      if (!user) return { ok: false, error: 'not-signed-in' };
      if (!rooms.has(code)) return { ok: false, error: 'rejected' };
      const result = await this.run(code, (room, c) => joinRoom(room, user.uid, profile, c));
      if (result.ok) return { ok: true };
      return { ok: false, error: result.error === 'invalid-name' ? 'invalid-name' : 'rejected' };
    },

    async endRoom(code) {
      rooms.delete(code);
      notify(code);
    },

    async removeExpiredRooms(keep) {
      const user = auth.current();
      for (const [code, room] of rooms) {
        if (code !== keep && room.hostUid === user?.uid && room.expiresAt < time()) rooms.delete(code);
      }
    },

    async run(code, command: RoomCommand) {
      const user = auth.current();
      if (!user) return { ok: false, error: 'not-signed-in' };
      const room = rooms.get(code);
      if (!room) return { ok: false, error: 'no-such-room' };
      const result = command(room, ctx(), { uid: user.uid, isHost: room.hostUid === user.uid });
      if (result.ok) {
        rooms.set(code, result.room);
        notify(code);
      }
      return result;
    },
  };
}
