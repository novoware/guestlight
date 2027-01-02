// RoomSync over Firestore: one room document, listened to by every device, changed only
// through transactions that apply core commands. Firestore security rules are the real gatekeeper.

import { FirebaseError } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { createRoom as newRoom, joinRoom, type Context, type Result } from '../core/commands';
import type { Actor, Room } from '../core/model';
import { isValidJoinKey, makeJoinKey, makeRoomCode, normalizeRoomCode, type RandomInt } from '../core/roomCode';
import type { Auth } from '../ports/Auth';
import { NotAllowedToHostError, type CreatedRoom, type JoinError, type RoomCommand, type RoomSync, type RunError } from '../ports/RoomSync';
import { secureRandomInt, sha256Hex } from './random';

export interface RoomSyncDeps {
  db: Firestore;
  auth: Auth;
  random?: RandomInt;
  now?: () => number;
  newId?: () => string;
}

const MAX_CODE_ATTEMPTS = 10;
const MAX_RUN_ATTEMPTS = 12;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const roomRef = (db: Firestore, code: string) => doc(db, 'rooms', code);

function errorCode(error: unknown): string | undefined {
  return error instanceof FirebaseError ? error.code : undefined;
}

function toRunError(error: unknown): RunError {
  switch (errorCode(error)) {
    case 'permission-denied':
      return 'denied';
    case 'aborted':
      return 'conflict';
    case 'unavailable':
    case 'deadline-exceeded':
    case 'failed-precondition': // "client is offline"
      return 'offline';
    default:
      throw error;
  }
}

export function createFirestoreRoomSync(deps: RoomSyncDeps): RoomSync {
  const { db, auth } = deps;
  const random = deps.random ?? secureRandomInt;
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? (() => crypto.randomUUID());

  // One attempt: read the room, apply the command, write it back, all in a transaction.
  async function runOnce(code: string, command: RoomCommand): Promise<Result | { ok: false; error: RunError }> {
    const user = auth.current();
    if (!user) return { ok: false, error: 'not-signed-in' };
    try {
      return await runTransaction(db, async (tx) => {
        const ref = roomRef(db, code);
        const snap = await tx.get(ref);
        if (!snap.exists()) return { ok: false as const, error: 'no-such-room' as const };
        const room = snap.data() as Room;
        const actor: Actor = { uid: user.uid, isHost: room.hostUid === user.uid };
        const ctx: Context = { now: now(), newId };
        const result = command(room, ctx, actor);
        if (result.ok) tx.set(ref, result.room);
        return result;
      });
    } catch (error) {
      return { ok: false, error: toRunError(error) };
    }
  }

  // When many phones write at once (everyone scanning the QR together), some writes are built
  // from a room that has just changed. Firestore's rules check rev before its own conflict check,
  // so such a write comes back as "denied", not "conflict". Retrying with jitter re-reads the room
  // and succeeds; a write that is really denied just fails a few times and gives up.
  async function run(code: string, command: RoomCommand): Promise<Result | { ok: false; error: RunError }> {
    let result = await runOnce(code, command);
    for (let attempt = 1; attempt < MAX_RUN_ATTEMPTS; attempt++) {
      const retryable = !result.ok && (result.error === 'denied' || result.error === 'conflict');
      if (!retryable) break;
      await sleep(Math.random() * Math.min(1_500, 40 * 2 ** attempt)); // full jitter, exponential, capped
      result = await runOnce(code, command);
    }
    return result;
  }

  async function endRoom(code: string): Promise<void> {
    // Members go first, in their own batches; the room and its code go last, in one batch.
    // Rules let the host delete all of these, and check the room before it is deleted.
    const members = await getDocs(collection(db, 'rooms', code, 'members'));
    for (let i = 0; i < members.docs.length; i += 400) {
      const batch = writeBatch(db);
      members.docs.slice(i, i + 400).forEach((m) => batch.delete(m.ref));
      await batch.commit();
    }
    const batch = writeBatch(db);
    batch.delete(doc(db, 'rooms', code, 'private', 'keys'));
    batch.delete(roomRef(db, code));
    batch.delete(doc(db, 'codes', code));
    await batch.commit();
  }

  return {
    async createRoom(): Promise<CreatedRoom> {
      const user = auth.current();
      if (!user?.isHost) throw new Error('Only a host signed in with Google can create a room');

      // Ask first. A refusal for this reason would otherwise look like a taken code and be retried.
      const entry = await getDoc(doc(db, 'hosts', user.uid)).catch((error: unknown) => {
        if (errorCode(error) === 'permission-denied') return null;
        throw error;
      });
      if (entry?.data()?.['enabled'] !== true) throw new NotAllowedToHostError();

      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
        const code = makeRoomCode(random);
        const joinKey = makeJoinKey(random);
        const ctx: Context = { now: now(), newId };
        const room = newRoom(code, user.uid, ctx);
        const batch = writeBatch(db);
        batch.set(doc(db, 'codes', code), { hostUid: user.uid, expiresAt: room.expiresAt });
        batch.set(roomRef(db, code), room);
        batch.set(doc(db, 'rooms', code, 'private', 'keys'), { keyHash: await sha256Hex(joinKey) });
        try {
          await batch.commit();
          return { code, joinKey, room };
        } catch (error) {
          // A code that is already claimed shows up as permission-denied: try another.
          if (errorCode(error) !== 'permission-denied') throw error;
        }
      }
      throw new Error('Could not find a free room code');
    },

    watch(code, onRoom, onError) {
      return onSnapshot(
        roomRef(db, code),
        (snap) => onRoom(snap.exists() ? (snap.data() as Room) : null),
        (error) => {
          // Rules deny reads of rooms that do not exist or that you have not joined.
          if (error.code === 'permission-denied') onRoom(null);
          else onError(error);
        },
      );
    },

    async join(rawCode, key, profile): Promise<{ ok: true } | { ok: false; error: JoinError }> {
      const code = normalizeRoomCode(rawCode);
      if (!code) return { ok: false, error: 'invalid-code' };
      if (key !== null && !isValidJoinKey(key)) return { ok: false, error: 'rejected' };
      const user = auth.current();
      if (!user) return { ok: false, error: 'not-signed-in' };

      // Step 1: prove you hold the key (skipped when you already joined, e.g. after a reload).
      // The host is let in by hostUid and needs no member document, so a denied host goes on to step 2.
      const memberRef = doc(db, 'rooms', code, 'members', user.uid);
      try {
        const existing = await getDoc(memberRef);
        if (!existing.exists()) await setDoc(memberRef, key === null ? {} : { key });
      } catch (error) {
        if (errorCode(error) !== 'permission-denied') throw error;
        if (!user.isHost) return { ok: false, error: 'rejected' };
      }

      // Step 2: now allowed to read the room, add the singer entry.
      const result = await run(code, (room, ctx) => joinRoom(room, user.uid, profile, ctx));
      if (result.ok) return { ok: true };
      if (result.error === 'invalid-name') return { ok: false, error: 'invalid-name' };
      if (result.error === 'conflict' || result.error === 'offline') return { ok: false, error: 'try-again' };
      return { ok: false, error: 'rejected' };
    },

    endRoom,

    // Reads only this host's rooms. Expiry is checked here, so the query needs no extra index.
    async removeExpiredRooms(keep) {
      const user = auth.current();
      if (!user?.isHost) return;
      const mine = await getDocs(query(collection(db, 'rooms'), where('hostUid', '==', user.uid)));
      for (const room of mine.docs) {
        if (room.id === keep || (room.data() as Room).expiresAt >= now()) continue;
        // One that will not delete must not stop the rest; it is tried again next time.
        await endRoom(room.id).catch(() => undefined);
      }
    },

    run,
  };
}
