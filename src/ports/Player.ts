// The YouTube player on Stage. Created once; songs change with load(), never by re-mounting.

import type { Unsubscribe } from './Auth';

export interface PlayerEvents {
  onPlaying?: () => void;
  onEnded?: () => void;
  // YouTube error codes: 2, 5, 100, 101, 150 and so on. Stage skips the song.
  onError?: (code: number) => void;
  onAutoplayBlocked?: () => void;
  onBuffering?: () => void;
}

export interface Player {
  ready(): Promise<void>;
  load(videoId: string, startSec?: number): void;
  pause(): void;
  resume(): void;
  seekTo(sec: number): void;
  positionSec(): number;
  setVolume(percent: number): void;
  subscribe(events: PlayerEvents): Unsubscribe;
}
