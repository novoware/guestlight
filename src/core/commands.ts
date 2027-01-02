// Room commands: each takes the current room and returns the next one, or says why not.
// They never change the room they are given, and never read the clock or make IDs on their
// own: the caller passes both in a Context. Adapters apply the result inside a transaction.
// Firestore security rules repeat these checks; the rules are the real enforcement.

import { cleanLinkMeta, linksAllowed } from './linkSongs';
import type { Actor, ControlCommand, QueueItem, Room, RoomSettings, Rotation } from './model';
import { insertItem, lockedCount } from './rotation';

export interface Context {
  now: number; // ms since the epoch
  newId: () => string;
}

export type CommandError =
  | 'forbidden'
  | 'banned'
  | 'not-joined'
  | 'invalid-name'
  | 'limit-reached'
  | 'already-queued'
  | 'missing-meta'
  | 'links-off'
  | 'not-found'
  | 'is-playing'
  | 'invalid-index'
  | 'invalid-settings'
  | 'not-in-history'
  | 'nothing-playing'
  | 'already-playing'
  | 'queue-empty'
  | 'cannot-ban-host'
  | 'invalid-control'
  | 'no-control';

export type Result = { ok: true; room: Room } | { ok: false; error: CommandError };

export interface SongInput {
  songId: string;
  source: 'library' | 'link';
  meta?: { title: string; channel: string; durationSec?: number }; // required for link songs
}

export const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
export const HISTORY_LIMIT = 50;
export const MAX_NAME_LENGTH = 24;
export const MAX_PER_GUEST_LIMIT = 50;
export const MIN_LINK_SEC = 60;
export const MAX_LINK_SEC_LIMIT = 3_600;
export const DEFAULT_SETTINGS: RoomSettings = { rotation: 'fifo', maxPerGuest: 10, open: false };

const fail = (error: CommandError): Result => ({ ok: false, error });

// Every successful command bumps rev and pushes the expiry out.
function commit(room: Room, changes: Partial<Room>, ctx: Context): Result {
  return { ok: true, room: { ...room, ...changes, rev: room.rev + 1, expiresAt: ctx.now + ROOM_TTL_MS } };
}

function isPlayingItem(room: Room, itemId: string): boolean {
  return lockedCount(room.queue, room.now?.itemId ?? null) === 1 && room.queue[0]?.id === itemId;
}

// Drops the given items and keeps the per-guest counts in step.
function withoutItems(room: Room, drop: (item: QueueItem) => boolean): Pick<Room, 'queue' | 'counts'> {
  const counts = { ...room.counts };
  const queue = room.queue.filter((item) => {
    if (!drop(item)) return true;
    const left = (counts[item.singerUid] ?? 0) - 1;
    if (left > 0) counts[item.singerUid] = left;
    else delete counts[item.singerUid];
    return false;
  });
  return { queue, counts };
}

// Guests are trusted: anyone in the room may remove or move any waiting song. The host always may.
function notAllowedToEditQueue(room: Room, actor: Actor): CommandError | null {
  if (actor.isHost) return null;
  if (room.banned.includes(actor.uid)) return 'banned';
  return room.singers[actor.uid] ? null : 'not-joined';
}

export function createRoom(code: string, hostUid: string, ctx: Context): Room {
  return {
    code,
    hostUid,
    libraryVersion: 0,
    singers: {},
    queue: [],
    counts: {},
    history: [],
    now: null,
    control: null,
    settings: { ...DEFAULT_SETTINGS },
    banned: [],
    started: false,
    rev: 0,
    expiresAt: ctx.now + ROOM_TTL_MS,
  };
}

export function joinRoom(
  room: Room,
  uid: string,
  profile: { name: string; avatar: string },
  ctx: Context,
): Result {
  if (room.banned.includes(uid)) return fail('banned');
  const name = profile.name.trim();
  if (name.length === 0 || [...name].length > MAX_NAME_LENGTH) return fail('invalid-name');
  const joinedAt = room.singers[uid]?.joinedAt ?? ctx.now;
  return commit(room, { singers: { ...room.singers, [uid]: { name, avatar: profile.avatar, joinedAt } } }, ctx);
}

export function addSong(room: Room, actor: Actor, input: SongInput, ctx: Context): Result {
  if (room.banned.includes(actor.uid)) return fail('banned');
  if (!room.singers[actor.uid]) return fail('not-joined');
  if (input.source === 'link' && !linksAllowed(room.settings)) return fail('links-off');
  const meta = input.source === 'link' ? cleanLinkMeta(input.meta) : null;
  if (input.source === 'link' && !meta) return fail('missing-meta');
  if ((room.counts[actor.uid] ?? 0) >= room.settings.maxPerGuest) return fail('limit-reached');
  if (room.queue.some((i) => i.singerUid === actor.uid && i.songId === input.songId)) {
    return fail('already-queued');
  }

  const item: QueueItem = {
    id: ctx.newId(),
    songId: input.songId,
    singerUid: actor.uid,
    addedAt: ctx.now,
    source: input.source,
    ...(meta ? { meta } : {}),
  };
  const locked = lockedCount(room.queue, room.now?.itemId ?? null);
  return commit(
    room,
    {
      queue: insertItem(room.queue, item, room.settings.rotation, locked),
      counts: { ...room.counts, [actor.uid]: (room.counts[actor.uid] ?? 0) + 1 },
    },
    ctx,
  );
}

export function removeItem(room: Room, actor: Actor, itemId: string, ctx: Context): Result {
  const denied = notAllowedToEditQueue(room, actor);
  if (denied) return fail(denied);
  const item = room.queue.find((i) => i.id === itemId);
  if (!item) return fail('not-found');
  if (isPlayingItem(room, itemId)) return fail('is-playing'); // use skip
  return commit(room, withoutItems(room, (i) => i.id === itemId), ctx);
}

export function singAgain(room: Room, actor: Actor, songId: string, input: Omit<SongInput, 'songId'>, ctx: Context): Result {
  if (!room.history.some((h) => h.songId === songId)) return fail('not-in-history');
  return addSong(room, actor, { ...input, songId }, ctx);
}

// Stage: put the first song on the Next up card.
export function startNext(room: Room, actor: Actor, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  if (room.now) return fail('already-playing');
  const first = room.queue[0];
  if (!first) return fail('queue-empty');
  return commit(room, { now: { itemId: first.id, state: 'next-up', startedAt: ctx.now, offsetSec: 0 } }, ctx);
}

// Stage: the Next up card is over and the video starts.
export function beginPlaying(room: Room, actor: Actor, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  if (!room.now) return fail('nothing-playing');
  return commit(room, { now: { ...room.now, state: 'playing', startedAt: ctx.now, offsetSec: 0 } }, ctx);
}

function finishCurrent(room: Room, actor: Actor, ctx: Context, sung: boolean): Result {
  if (!actor.isHost) return fail('forbidden');
  const current = room.queue[0];
  if (!room.now || !current || current.id !== room.now.itemId) return fail('nothing-playing');
  const history = sung
    ? [...room.history, { songId: current.songId, singerUid: current.singerUid, endedAt: ctx.now }].slice(-HISTORY_LIMIT)
    : room.history;
  return commit(room, { ...withoutItems(room, (i) => i.id === current.id), history, now: null }, ctx);
}

// The video ended: remove it and add it to Recently sung.
export function songEnded(room: Room, actor: Actor, ctx: Context): Result {
  return finishCurrent(room, actor, ctx, true);
}

// Skipped or unplayable: remove it without adding it to Recently sung.
// Stage: the host pressed Start the party, so phones stop saying "waiting for the host".
export function startParty(room: Room, actor: Actor, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  return commit(room, { started: true }, ctx);
}

export function skip(room: Room, actor: Actor, ctx: Context): Result {
  return finishCurrent(room, actor, ctx, false);
}

export function reorder(room: Room, actor: Actor, itemId: string, toIndex: number, ctx: Context): Result {
  const denied = notAllowedToEditQueue(room, actor);
  if (denied) return fail(denied);
  const from = room.queue.findIndex((i) => i.id === itemId);
  if (from === -1) return fail('not-found');
  if (isPlayingItem(room, itemId)) return fail('is-playing');
  const locked = lockedCount(room.queue, room.now?.itemId ?? null);
  if (!Number.isInteger(toIndex) || toIndex < locked || toIndex >= room.queue.length) return fail('invalid-index');
  const queue = [...room.queue];
  const [moved] = queue.splice(from, 1);
  queue.splice(toIndex, 0, moved!);
  return commit(room, { queue }, ctx);
}

export function updateSettings(room: Room, actor: Actor, patch: Partial<RoomSettings>, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  const settings = { ...room.settings, ...patch };
  const rotations: Rotation[] = ['round-robin', 'fifo'];
  if (
    !rotations.includes(settings.rotation) ||
    !Number.isInteger(settings.maxPerGuest) ||
    settings.maxPerGuest < 1 ||
    settings.maxPerGuest > MAX_PER_GUEST_LIMIT ||
    typeof settings.open !== 'boolean' ||
    (settings.videoQr !== undefined && typeof settings.videoQr !== 'boolean') ||
    (settings.allowLinks !== undefined && typeof settings.allowLinks !== 'boolean') ||
    (settings.maxLinkSec !== undefined &&
      (!Number.isInteger(settings.maxLinkSec) || settings.maxLinkSec < MIN_LINK_SEC || settings.maxLinkSec > MAX_LINK_SEC_LIMIT))
  ) {
    return fail('invalid-settings');
  }
  return commit(room, { settings }, ctx);
}

// Bans a guest and removes their waiting songs. The song playing now is allowed to finish.
export function banGuest(room: Room, actor: Actor, uid: string, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  if (uid === room.hostUid) return fail('cannot-ban-host');
  const banned = room.banned.includes(uid) ? room.banned : [...room.banned, uid];
  const rest = withoutItems(room, (i) => i.singerUid === uid && !isPlayingItem(room, i.id));
  return commit(room, { ...rest, banned }, ctx);
}

export function unbanGuest(room: Room, actor: Actor, uid: string, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  return commit(room, { banned: room.banned.filter((b) => b !== uid) }, ctx);
}

const CONTROL_COMMANDS: ControlCommand['cmd'][] = ['skip', 'pause', 'resume', 'seek'];

// The host's phone asks Stage to do something. Stage is the only device that drives the
// player, so the phone only leaves a note in `control`; Stage carries it out with applyControl.
// seq is the new rev, which only ever grows.
export function sendControl(
  room: Room,
  actor: Actor,
  request: { cmd: ControlCommand['cmd']; arg?: number },
  ctx: Context,
): Result {
  if (!actor.isHost) return fail('forbidden');
  if (!CONTROL_COMMANDS.includes(request.cmd)) return fail('invalid-control');
  if (request.cmd === 'seek' && !(Number.isFinite(request.arg) && request.arg! >= 0)) return fail('invalid-control');
  if (!room.now) return fail('nothing-playing');
  const control: ControlCommand = {
    cmd: request.cmd,
    ...(request.cmd === 'seek' ? { arg: request.arg } : {}),
    seq: room.rev + 1,
    by: actor.uid,
  };
  return commit(room, { control }, ctx);
}

// The singer of the song on now may end it early. Guests cannot skip anyone else's song.
// Stage carries it out like a host skip; the request names the song so a late one is ignored.
export function stopMySong(room: Room, actor: Actor, ctx: Context): Result {
  if (room.banned.includes(actor.uid)) return fail('banned');
  const current = room.now && room.queue[0]?.id === room.now.itemId ? room.queue[0] : undefined;
  if (!current) return fail('nothing-playing');
  if (current.singerUid !== actor.uid) return fail('forbidden');
  return commit(room, { control: { cmd: 'skip', itemId: current.id, seq: room.rev + 1, by: actor.uid } }, ctx);
}

// Stage: do what the host's phone asked, and clear it in the same write. positionSec is the
// player's current position, which only Stage knows. A command that no longer makes sense
// (pause while already paused) is just cleared.
export function applyControl(room: Room, actor: Actor, positionSec: number, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  const control = room.control;
  if (!control) return fail('no-control');
  const now = room.now && room.queue[0]?.id === room.now.itemId ? room.now : null;

  if (control.cmd === 'skip') {
    // A skip aimed at a song that has already ended must not cut the next singer's song.
    if (!now || (control.itemId !== undefined && control.itemId !== now.itemId)) {
      return commit(room, { control: null }, ctx);
    }
    const skipped = finishCurrent(room, actor, ctx, false);
    return skipped.ok ? { ok: true, room: { ...skipped.room, control: null } } : skipped;
  }

  let next = now;
  if (now) {
    if (control.cmd === 'pause' && now.state === 'playing') {
      next = { ...now, state: 'paused', startedAt: ctx.now, offsetSec: positionSec };
    } else if (control.cmd === 'resume' && now.state === 'paused') {
      next = { ...now, state: 'playing', startedAt: ctx.now };
    } else if (control.cmd === 'seek' && now.state !== 'next-up') {
      next = { ...now, startedAt: ctx.now, offsetSec: control.arg ?? now.offsetSec };
    }
  }
  return commit(room, { control: null, now: next }, ctx);
}

// Stage: forget a song marked as playing that is not really first in the queue (a stuck room).
export function clearNow(room: Room, actor: Actor, ctx: Context): Result {
  if (!actor.isHost) return fail('forbidden');
  if (!room.now) return fail('nothing-playing');
  return commit(room, { now: null }, ctx);
}
