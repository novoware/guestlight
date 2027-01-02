// Player over the YouTube IFrame Player API (the only YouTube playback API; it draws no quota).
// One player is created and every song is loaded into it with loadVideoById, because
// re-mounting the iframe would lose the autoplay permission the "Start the party" tap earned.

import type { Player, PlayerEvents } from '../ports/Player';
import type { Unsubscribe } from '../ports/Auth';

// The small part of the IFrame API this adapter uses.
interface YTPlayerInstance {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  pauseVideo(): void;
  stopVideo(): void;
  playVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  setVolume(percent: number): void;
  destroy(): void;
}

interface YTPlayerOptions {
  host: string;
  width: string;
  height: string;
  playerVars: Record<string, string | number>;
  events: {
    onReady: () => void;
    onStateChange: (event: { data: number }) => void;
    onError: (event: { data: number }) => void;
    onAutoplayBlocked?: () => void;
  };
}

export interface YTApi {
  Player: new (element: HTMLElement, options: YTPlayerOptions) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

// YT.PlayerState values.
const ENDED = 0;
const PLAYING = 1;
const BUFFERING = 3;

let apiPromise: Promise<YTApi> | null = null;

// Loads https://www.youtube.com/iframe_api once and resolves with the YT namespace.
export function loadYouTubeApi(): Promise<YTApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise<YTApi>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      apiPromise = null;
      reject(new Error('Could not load the YouTube player'));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

export interface YouTubePlayerOptions {
  loadApi?: () => Promise<YTApi>; // for tests
}

// Creates the player inside `container`. The container's contents belong to YouTube from here on.
export function createYouTubePlayer(container: HTMLElement, options: YouTubePlayerOptions = {}): Player {
  const listeners = new Set<PlayerEvents>();
  const emit = (pick: (events: PlayerEvents) => (() => void) | ((code: number) => void) | undefined, arg?: number) => {
    listeners.forEach((events) => (pick(events) as ((a?: number) => void) | undefined)?.(arg));
  };

  let instance: YTPlayerInstance | null = null;
  const ready = (options.loadApi ?? loadYouTubeApi)().then(
    (api) =>
      new Promise<void>((resolve) => {
        const mount = document.createElement('div');
        container.appendChild(mount);
        instance = new api.Player(mount, {
          host: 'https://www.youtube-nocookie.com', // privacy-enhanced embeds
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 0,
            rel: 0,
            playsinline: 1,
            disablekb: 1,
            fs: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => resolve(),
            onStateChange: ({ data }) => {
              if (data === ENDED) emit((e) => e.onEnded);
              else if (data === PLAYING) emit((e) => e.onPlaying);
              else if (data === BUFFERING) emit((e) => e.onBuffering);
            },
            onError: ({ data }) => emit((e) => e.onError, data),
            onAutoplayBlocked: () => emit((e) => e.onAutoplayBlocked),
          },
        });
      }),
  );

  // Commands wait for the player to be ready and run in the order they were given.
  let queue: Promise<void> = ready;
  const whenReady = (run: (player: YTPlayerInstance) => void) => {
    queue = queue.then(() => run(instance!));
  };

  return {
    ready: () => ready,
    load: (videoId, startSec = 0) => whenReady((p) => p.loadVideoById({ videoId, startSeconds: startSec })),
    stop: () => whenReady((p) => p.stopVideo()),
    pause: () => whenReady((p) => p.pauseVideo()),
    resume: () => whenReady((p) => p.playVideo()),
    seekTo: (sec) => whenReady((p) => p.seekTo(sec, true)),
    positionSec: () => instance?.getCurrentTime() ?? 0,
    durationSec: () => instance?.getDuration() ?? 0,
    setVolume: (percent) => whenReady((p) => p.setVolume(percent)),
    subscribe(events): Unsubscribe {
      listeners.add(events);
      return () => listeners.delete(events);
    },
  };
}
