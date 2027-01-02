// A scriptable Player for tests and end-to-end runs: no YouTube, no network.

import type { Unsubscribe } from '../ports/Auth';
import type { Player, PlayerEvents } from '../ports/Player';

export interface FakePlayer extends Player {
  loads: { videoId: string; startSec: number }[];
  state: 'idle' | 'playing' | 'paused';
  position: number;
  duration: number; // what durationSec() reports; scripted by the test
  volume: number;
  // Scripting helpers: what YouTube would report.
  emit: {
    playing(): void;
    ended(): void;
    error(code: number): void;
    buffering(): void;
    autoplayBlocked(): void;
  };
}

export function createFakePlayer(): FakePlayer {
  const listeners = new Set<PlayerEvents>();
  const fire = (pick: (e: PlayerEvents) => ((code: number) => void) | (() => void) | undefined, arg?: number) =>
    listeners.forEach((e) => (pick(e) as ((a?: number) => void) | undefined)?.(arg));

  const player: FakePlayer = {
    loads: [],
    state: 'idle',
    position: 0,
    duration: 0,
    volume: 100,
    ready: async () => {},
    load(videoId, startSec = 0) {
      player.loads.push({ videoId, startSec });
      player.position = startSec;
      player.state = 'playing';
    },
    stop: () => void (player.state = 'idle'),
    pause: () => void (player.state = 'paused'),
    resume: () => void (player.state = 'playing'),
    seekTo: (sec) => void (player.position = sec),
    positionSec: () => player.position,
    durationSec: () => player.duration,
    setVolume: (percent) => void (player.volume = percent),
    subscribe(events): Unsubscribe {
      listeners.add(events);
      return () => listeners.delete(events);
    },
    emit: {
      playing: () => fire((e) => e.onPlaying),
      ended: () => fire((e) => e.onEnded),
      error: (code) => fire((e) => e.onError, code),
      buffering: () => fire((e) => e.onBuffering),
      autoplayBlocked: () => fire((e) => e.onAutoplayBlocked),
    },
  };
  return player;
}
