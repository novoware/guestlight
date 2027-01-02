// Runs the show on Stage: watches the room, drives the YouTube player, and writes the room
// forward as songs start and end. The decisions come from core/stage.ts; this class carries
// them out. It is plain TypeScript with its dependencies passed in, so it is tested without a
// browser or a YouTube player.

import { applyControl, beginPlaying, clearNow, skip, songEnded, startNext, type Context, type Result } from '../../core/commands';
import { linkTooLong, makePick, type GuestPick } from '../../core/linkSongs';
import type { Actor, QueueItem, Room } from '../../core/model';
import { desiredPlayback, nextStageAction } from '../../core/stage';
import type { Player } from '../../ports/Player';
import type { RoomSync } from '../../ports/RoomSync';

const RETRY_MS = 2_000;

// One line of the player's story, shown on /stage?debug=1. sec = seconds since the song loaded.
export interface LogLine {
  sec: number;
  text: string;
}
const LOG_LIMIT = 20;

export interface StageStatus {
  autoplayBlocked: boolean;
}

export interface StageControllerDeps {
  sync: RoomSync;
  code: string;
  player: Player;
  now: () => number;
  // Calls fn after ms; returns a function that cancels it.
  schedule: (fn: () => void, ms: number) => () => void;
  // A song a guest brought by link was sung to the end. Stage passes it on to the host's inbox.
  onLinkSung?: (pick: GuestPick) => void;
}

const markOf = (room: Room) => `${room.now?.startedAt}:${room.now?.offsetSec}`;

type Command = (room: Room, actor: Actor, ctx: Context) => Result;

export class StageController {
  status: StageStatus = { autoplayBlocked: false };

  private room: Room | null = null;
  private loadedItemId: string | null = null;
  private lastMark = ''; // startedAt and offsetSec of the last playback state we matched
  private paused = false;
  private pending = 0; // commands being written
  private dirty = false; // the room changed while a command was being written
  private cancelWake: (() => void) | null = null;
  private readonly finished = new Set<string>();
  private readonly listeners = new Set<(status: StageStatus) => void>();
  private readonly logListeners = new Set<(log: readonly LogLine[]) => void>();
  private loadedAt = 0;
  private lines: LogLine[] = [];
  private readonly stopPlayerEvents: () => void;
  private disposed = false;

  constructor(private readonly deps: StageControllerDeps) {
    this.stopPlayerEvents = deps.player.subscribe({
      onPlaying: () => {
        this.note(`playing at ${Math.round(this.deps.player.positionSec())}s`);
        this.setAutoplayBlocked(false);
        this.skipIfTooLong();
      },
      onBuffering: () => this.note('buffering'),
      onEnded: () => {
        this.note(`ended at ${Math.round(this.deps.player.positionSec())}s`);
        const length = this.deps.player.durationSec();
        const item = this.finishCurrent(songEnded);
        if (item?.source === 'link') {
          const pick = makePick(item, length, this.deps.now());
          if (pick) this.deps.onLinkSung?.(pick);
        }
      },
      onError: (code) => {
        this.note(`error ${code}: skipping`);
        this.finishCurrent(skip);
      },
      onAutoplayBlocked: () => {
        this.note('autoplay blocked');
        this.setAutoplayBlocked(true);
      },
    });
  }

  // Call with every room snapshot.
  onRoom(room: Room): void {
    if (this.disposed) return;
    this.room = room;
    this.syncPlayer(room);
    this.act();
  }

  // What the player has said lately, newest last, for the debug panel.
  get log(): readonly LogLine[] {
    return this.lines;
  }

  onLog(listener: (log: readonly LogLine[]) => void): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  private note(text: string): void {
    const sec = this.loadedAt === 0 ? 0 : Math.round((this.deps.now() - this.loadedAt) / 1000);
    this.lines = [...this.lines, { sec, text }].slice(-LOG_LIMIT);
    this.logListeners.forEach((l) => l(this.lines));
  }

  subscribe(listener: (status: StageStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // The "tap to resume" button, shown when the browser blocked autoplay.
  resumePlayback(): void {
    this.note('tap to resume');
    this.deps.player.resume();
    this.setAutoplayBlocked(false);
  }

  dispose(): void {
    this.disposed = true;
    this.cancelWake?.();
    this.stopPlayerEvents();
    this.listeners.clear();
    this.logListeners.clear();
  }

  // ---- what to do next ---------------------------------------------------------------

  private act(): void {
    this.cancelWake?.();
    this.cancelWake = null;
    if (this.disposed || !this.room) return;
    if (this.pending > 0) {
      this.dirty = true;
      return;
    }

    const action = nextStageAction(this.room, this.deps.now());
    switch (action.type) {
      case 'apply-control':
        return this.run((room, actor, ctx) => applyControl(room, actor, this.deps.player.positionSec(), ctx));
      case 'start-next':
        return this.run(startNext);
      case 'begin-playing':
        return this.run(beginPlaying);
      case 'recover':
        return this.run(clearNow);
      case 'wait':
        if (action.untilMs !== undefined) {
          this.cancelWake = this.deps.schedule(() => this.act(), Math.max(0, action.untilMs - this.deps.now()));
        }
    }
  }

  private run(command: Command): void {
    this.pending++;
    const done = (retry: boolean) => {
      this.pending--;
      if (this.disposed) return;
      if (retry) this.cancelWake = this.deps.schedule(() => this.act(), RETRY_MS);
      else if (this.dirty && this.pending === 0) {
        this.dirty = false;
        this.act();
      }
    };
    this.deps.sync
      .run(this.deps.code, (room, ctx, actor) => command(room, actor, ctx))
      .then(
        (result) => done(!result.ok && ['offline', 'conflict', 'denied'].includes(result.error)),
        () => done(true),
      );
  }

  // ---- the player --------------------------------------------------------------------

  private syncPlayer(room: Room): void {
    const want = desiredPlayback(room, this.deps.now());
    const { player } = this.deps;
    if (!want || !room.now) {
      // The song was skipped or could not play. Without this it carries on until the next one loads.
      if (this.loadedItemId !== null) {
        this.loadedItemId = null;
        player.stop();
      }
      return;
    }

    if (this.loadedItemId !== want.item.id) {
      this.loadedItemId = want.item.id;
      this.loadedAt = this.deps.now();
      this.note(`load ${want.item.songId}${want.startSec > 0 ? ` from ${Math.round(want.startSec)}s` : ''}`);
      this.setAutoplayBlocked(false); // a block belongs to the song it happened on
      this.lastMark = markOf(room);
      this.paused = want.paused;
      player.load(want.item.songId, want.startSec);
      if (want.paused) player.pause();
      return;
    }

    if (want.paused !== this.paused) {
      this.paused = want.paused;
      if (want.paused) {
        player.pause();
      } else {
        player.resume();
      }
    }
    if (markOf(room) !== this.lastMark) {
      this.lastMark = markOf(room);
      // A seek (or a pause/resume) moved the mark; only jump if the player is somewhere else.
      if (Math.abs(player.positionSec() - want.startSec) > 2) player.seekTo(want.startSec);
    }
  }

  // The song on screen ended, or could not play. Written once per song. Gives back the song it
  // finished, or null when there was nothing to finish.
  private finishCurrent(command: Command): QueueItem | null {
    const now = this.room?.now;
    if (!now || now.state === 'next-up' || now.itemId !== this.loadedItemId) return null;
    if (this.finished.has(now.itemId)) return null;
    this.finished.add(now.itemId);
    const item = this.room!.queue.find((i) => i.id === now.itemId) ?? null;
    this.run(command);
    return item;
  }

  // A link song's length is unknown until it plays. Past the host's limit, it is skipped.
  private skipIfTooLong(): void {
    const room = this.room;
    const playing = room?.now && room.now.state !== 'next-up' ? room.queue.find((i) => i.id === room.now!.itemId) : undefined;
    if (!room || !playing || playing.source !== 'link' || playing.id !== this.loadedItemId) return;
    const length = this.deps.player.durationSec();
    if (!linkTooLong(room.settings, length)) return;
    this.note(`too long (${Math.round(length)}s): skipping`);
    this.finishCurrent(skip);
  }

  private setAutoplayBlocked(blocked: boolean): void {
    if (this.status.autoplayBlocked === blocked) return;
    this.status = { autoplayBlocked: blocked };
    this.listeners.forEach((l) => l(this.status));
  }
}
