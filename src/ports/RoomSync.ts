// The live party room: one document that Stage and every phone listen to.

import type { Context, Result } from '../core/commands';
import type { Actor, Room } from '../core/model';
import type { Unsubscribe } from './Auth';

export type { Unsubscribe };

// A core command, ready to run on the latest room. The adapter supplies the clock, ids and who is acting.
export type RoomCommand = (room: Room, ctx: Context, actor: Actor) => Result;

// The signed-in Google account is not on the owner's list of hosts, so it cannot create a party.
export class NotAllowedToHostError extends Error {
  constructor() {
    super('This Google account is not allowed to host parties.');
    this.name = 'NotAllowedToHostError';
  }
}

export interface CreatedRoom {
  code: string;
  joinKey: string; // goes in the QR link's #k= fragment; the room keeps only its hash
  room: Room;
}

// 'rejected' covers a wrong code, a wrong key and a ban alike, so a stranger learns nothing about rooms.
// 'try-again' is temporary: the room was busy or the phone is offline.
export type JoinError = 'invalid-code' | 'rejected' | 'invalid-name' | 'not-signed-in' | 'try-again';

// 'conflict' = the room kept changing and the write gave up; the caller may retry.
// 'offline' = the write could not reach the server.
export type RunError = 'no-such-room' | 'not-signed-in' | 'conflict' | 'offline' | 'denied';

export interface RoomSync {
  // Host only: claims a free 4-letter code and creates the room. Throws NotAllowedToHostError if the
  // account is not on the owner's list.
  createRoom(): Promise<CreatedRoom>;
  // The room's live state; null if it does not exist (or the caller may not read it).
  watch(code: string, onRoom: (room: Room | null) => void, onError: (error: Error) => void): Unsubscribe;
  // Guests: presents the QR key (null for an open room) and adds the guest to the room.
  join(
    code: string,
    key: string | null,
    profile: { name: string; avatar: string },
  ): Promise<{ ok: true } | { ok: false; error: JoinError }>;
  // Host: ends the party. Deletes the room, its members, its key hash and its code claim.
  endRoom(code: string): Promise<void>;
  // Host: ends their own parties that have expired, except `keep`.
  removeExpiredRooms(keep: string): Promise<void>;
  // Runs a core command against the latest room inside a transaction and writes the result.
  run(code: string, command: RoomCommand): Promise<Result | { ok: false; error: RunError }>;
}
