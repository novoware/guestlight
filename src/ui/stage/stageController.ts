// Runs the show on Stage: watches the room, drives the YouTube player, and writes the room
// forward as songs start and end. The decisions come from core/stage.ts; this class carries
// them out. It is plain TypeScript with its dependencies passed in, so it is tested without a
// browser or a YouTube player.

import { applyControl, beginPlaying, clearNow, skip, songEnded, startNext, type Context, type Result } from '../../core/commands';
import type { Actor, Room } from '../../core/model';
import { desiredPlayback, nextStageAction } from '../../core/stage';
import type { Player } from '../../ports/Player';
import type { RoomSync } from '../../ports/RoomSync';

export const STALL_MS = 20_000;
const RETRY_MS = 2_000;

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
  private cancelWatchdog: (() => void) | null = null;
  private readonly reloaded = new Set<string>();
  private readonly finished = new Set<string>();
  private readonly listeners = new Set<(status: StageStatus) => void>();
  private readonly stopPlayerEvents: () => void;
  private disposed = false;

  constructor(private readonly deps: StageControllerDeps) {
    this.stopPlayerEvents = deps.player.subscribe({
      onPlaying: () => {
        this.clearWatchdog();
        this.setAutoplayBlocked(false);
      },
      onBuffering: () => this.startWatchdog(),
      onEnded: () => this.finishCurrent(songEnded),
      onError: () => this.finishCurrent(skip),
      onAutoplayBlocked: () => this.setAutoplayBlocked(true),
    });
  }

  // Call with every room snapshot.
  onRoom(room: Room): void {
    if (this.disposed) return;
    this.room = room;
    this.syncPlayer(room);
    this.act();
  }

  subscribe(listener: (status: StageStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // The "tap to resume" button, shown when the browser blocked autoplay.
  resumePlayback(): void {
    this.deps.player.resume();
    this.setAutoplayBlocked(false);
  }

  dispose(): void {
    this.disposed = true;
    this.cancelWake?.();
    this.clearWatchdog();
    this.stopPlayerEvents();
    this.listeners.clear();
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
    if (!want || !room.now) return;
    const { player } = this.deps;

    if (this.loadedItemId !== want.item.id) {
      this.loadedItemId = want.item.id;
      this.lastMark = markOf(room);
      this.paused = want.paused;
      player.load(want.item.songId, want.startSec);
      if (want.paused) player.pause();
      else this.startWatchdog();
      return;
    }

    if (want.paused !== this.paused) {
      this.paused = want.paused;
      if (want.paused) {
        this.clearWatchdog();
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

  // The song on screen ended, or could not play. Written once per song.
  private finishCurrent(command: Command): void {
    const now = this.room?.now;
    if (!now || now.state === 'next-up' || now.itemId !== this.loadedItemId) return;
    if (this.finished.has(now.itemId)) return;
    this.finished.add(now.itemId);
    this.clearWatchdog();
    this.run(command);
  }

  // If the video neither plays nor errors for 20 s: reload it once, then give up and skip it.
  private startWatchdog(): void {
    if (this.cancelWatchdog) return;
    this.cancelWatchdog = this.deps.schedule(() => {
      this.cancelWatchdog = null;
      const item = this.room?.queue[0];
      if (!item || item.id !== this.loadedItemId) return;
      if (this.reloaded.has(item.id)) return this.finishCurrent(skip);
      this.reloaded.add(item.id);
      this.deps.player.load(item.songId, this.deps.player.positionSec());
      this.startWatchdog();
    }, STALL_MS);
  }

  private clearWatchdog(): void {
    this.cancelWatchdog?.();
    this.cancelWatchdog = null;
  }

  private setAutoplayBlocked(blocked: boolean): void {
    if (this.status.autoplayBlocked === blocked) return;
    this.status = { autoplayBlocked: blocked };
    this.listeners.forEach((l) => l(this.status));
  }
}
