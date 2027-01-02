import { createYouTubePlayer, type YTApi } from './yt-player';

// A stand-in for the YouTube IFrame API that records what the adapter does.
function fakeYT() {
  const created: { element: HTMLElement; options: any }[] = [];
  const calls: [string, ...unknown[]][] = [];
  let time = 0;
  let length = 0;
  const api: YTApi = {
    Player: class {
      constructor(element: HTMLElement, options: any) {
        created.push({ element, options });
        queueMicrotask(() => options.events.onReady());
      }
      loadVideoById(o: unknown) {
        calls.push(['load', o]);
      }
      stopVideo() {
        calls.push(['stop']);
      }
      pauseVideo() {
        calls.push(['pause']);
      }
      playVideo() {
        calls.push(['play']);
      }
      seekTo(s: number, ahead: boolean) {
        calls.push(['seek', s, ahead]);
      }
      getCurrentTime() {
        return time;
      }
      getDuration() {
        return length;
      }
      setVolume(v: number) {
        calls.push(['volume', v]);
      }
      destroy() {}
    } as unknown as YTApi['Player'],
  };
  return { api, created, calls, setTime: (t: number) => (time = t), setLength: (n: number) => (length = n) };
}

async function setup() {
  const yt = fakeYT();
  const container = document.createElement('div');
  const player = createYouTubePlayer(container, { loadApi: async () => yt.api });
  await player.ready();
  return { yt, container, player };
}

describe('createYouTubePlayer', () => {
  it('creates one player inside the container, from the privacy-enhanced host', async () => {
    const { yt, container } = await setup();
    expect(yt.created).toHaveLength(1);
    expect(container.children).toHaveLength(1);
    expect(yt.created[0]!.options.host).toBe('https://www.youtube-nocookie.com');
    expect(yt.created[0]!.options.playerVars).toMatchObject({ autoplay: 1, playsinline: 1 });
  });

  it('never creates a second player, however many songs it loads', async () => {
    const { yt, container, player } = await setup();
    player.load('aaaaaaaaaaa');
    player.load('bbbbbbbbbbb', 30);
    player.load('ccccccccccc');
    await player.ready();
    await Promise.resolve();
    expect(yt.created).toHaveLength(1);
    expect(container.children).toHaveLength(1);
  });

  it('changes songs with loadVideoById, in order, with the start position', async () => {
    const { yt, player } = await setup();
    player.load('aaaaaaaaaaa');
    player.load('bbbbbbbbbbb', 30);
    await new Promise((r) => setTimeout(r, 0));
    expect(yt.calls).toEqual([
      ['load', { videoId: 'aaaaaaaaaaa', startSeconds: 0 }],
      ['load', { videoId: 'bbbbbbbbbbb', startSeconds: 30 }],
    ]);
  });

  it('runs commands given before the player is ready, once it is', async () => {
    const yt = fakeYT();
    const player = createYouTubePlayer(document.createElement('div'), { loadApi: async () => yt.api });
    player.load('aaaaaaaaaaa');
    player.setVolume(40);
    expect(yt.calls).toEqual([]);
    await new Promise((r) => setTimeout(r, 0));
    expect(yt.calls).toEqual([['load', { videoId: 'aaaaaaaaaaa', startSeconds: 0 }], ['volume', 40]]);
  });

  it('pauses, resumes and seeks', async () => {
    const { yt, player } = await setup();
    player.pause();
    player.resume();
    player.seekTo(95);
    await new Promise((r) => setTimeout(r, 0));
    expect(yt.calls).toEqual([['pause'], ['play'], ['seek', 95, true]]);
  });

  it('reports the playhead from the player', async () => {
    const { yt, player } = await setup();
    expect(player.positionSec()).toBe(0);
    yt.setTime(73.5);
    expect(player.positionSec()).toBe(73.5);
  });

  it('is at 0 before the player exists', () => {
    const player = createYouTubePlayer(document.createElement('div'), { loadApi: () => new Promise(() => {}) });
    expect(player.positionSec()).toBe(0);
    expect(player.durationSec()).toBe(0);
  });

  it('reports the length of the video on screen, 0 until the player knows it', async () => {
    const { yt, player } = await setup();
    expect(player.durationSec()).toBe(0);
    yt.setLength(213);
    expect(player.durationSec()).toBe(213);
  });

  it("turns YouTube's states and errors into player events", async () => {
    const { yt, player } = await setup();
    const seen: string[] = [];
    const stop = player.subscribe({
      onEnded: () => seen.push('ended'),
      onPlaying: () => seen.push('playing'),
      onBuffering: () => seen.push('buffering'),
      onError: (code) => seen.push(`error ${code}`),
      onAutoplayBlocked: () => seen.push('blocked'),
    });
    const { events } = yt.created[0]!.options;
    events.onStateChange({ data: 1 });
    events.onStateChange({ data: 3 });
    events.onStateChange({ data: 2 }); // paused: not reported
    events.onStateChange({ data: 0 });
    events.onError({ data: 150 });
    events.onAutoplayBlocked();
    expect(seen).toEqual(['playing', 'buffering', 'ended', 'error 150', 'blocked']);
    stop();
    events.onStateChange({ data: 0 });
    expect(seen).toHaveLength(5);
  });
});
