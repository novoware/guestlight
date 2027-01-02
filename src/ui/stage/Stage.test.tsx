import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { addSong, joinRoom, type Context, updateSettings } from '../../core/commands';
import type { Song } from '../../core/model';
import { createFakePlayer, type FakePlayer } from '../../adapters/fake-player';
import { createStaticLibrary } from '../../adapters/static-library';
import { createFakeAuth } from '../../test/fakeAuth';
import { createFakeLinks } from '../../test/fakeLinks';
import { createMemoryGuestPicks } from '../../test/memoryPicks';
import { createMemoryRoomSync } from '../../test/memoryRoom';
import { resetStores } from '../hooks/stores';
import { PortsProvider, type Ports } from '../ports';
import Stage from './Stage';
import { loadSession, saveSession } from './session';

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn(async (value: string) => `data:text/plain;base64,${btoa(value)}`) },
}));

const HOST = { uid: 'host', isHost: true };
const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function song(id: string, title: string, artist: string): Song {
  return {
    id, title, artist, artistKey: artist.toLowerCase(), language: 'English', genres: ['Pop'], durationSec: 200,
    channel: 'Karaoke Co', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: Date.now(),
  };
}

function setup(options: { signedIn?: boolean; canHost?: boolean } = {}) {
  resetStores();
  localStorage.clear();
  const auth = createFakeAuth(options.signedIn === false ? null : HOST);
  const sync = createMemoryRoomSync(auth, { now: Date.now, canHost: options.canHost });
  const player: FakePlayer = createFakePlayer();
  const createPlayer = vi.fn((container: HTMLElement) => {
    container.appendChild(document.createElement('iframe'));
    return player;
  });
  const library = createStaticLibrary(
    { version: 1, songs: [song('vidHalo', 'Halo', 'Beyoncé'), song('vidQueen', 'Bohemian Rhapsody', 'Queen')], lists: [] },
    Date.now,
  );
  const loads = vi.spyOn(library, 'load');
  const links = createFakeLinks();
  const picks = createMemoryGuestPicks();
  const ports: Ports = { auth, sync, library, links, picks, createPlayer };
  const view = render(
    <PortsProvider ports={ports}>
      <Stage />
    </PortsProvider>,
  );
  return { auth, sync, player, createPlayer, ports, view, loads, picks };
}

// Each guest picked their own icon on their phone.
const ICONS: Record<string, string> = { Leo: '🎸', Mia: '🥁' };

// Guests join and queue songs, as other phones would.
function queue(sync: ReturnType<typeof setup>['sync'], ...entries: string[]) {
  let room = sync.get('BCDF')!;
  const ctx: Context = { now: Date.now(), newId: (() => { let n = 0; return () => `q${++n}${Math.random()}`; })() };
  for (const entry of entries) {
    const [name, songId] = entry.split(':') as [string, string];
    const actor = { uid: name, isHost: false };
    if (!room.singers[name]) {
      const j = joinRoom(room, name, { name, avatar: ICONS[name] ?? '🎤' }, ctx);
      if (j.ok) room = j.room;
    }
    const res = addSong(room, actor, { songId, source: 'library' }, ctx);
    if (!res.ok) throw new Error(res.error);
    room = res.room;
  }
  sync.set(room);
}

async function startParty() {
  fireEvent.click(screen.getByRole('button', { name: 'Start the party' }));
  await flush();
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('signing in', () => {
  it('asks the host to sign in with Google, then sets up a party', async () => {
    const { auth, sync } = setup({ signedIn: false });
    await flush();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
    expect(sync.get('BCDF')).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    await flush();
    expect(auth.current()).toEqual(HOST);
    expect(screen.getByLabelText('Room code')).toHaveTextContent('BCDF');
  });

  it('does not accept a guest as the host', async () => {
    const { auth } = setup({ signedIn: false });
    auth.set({ uid: 'guest', isHost: false });
    await flush();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  });
});

describe('loading the library', () => {
  it("loads the signed-in host's own library, and only once someone is signed in", async () => {
    const { auth, loads } = setup({ signedIn: false });
    await flush();
    expect(loads).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
    await flush();
    expect(auth.current()).toEqual(HOST);
    expect(loads).toHaveBeenCalledTimes(1);
    expect(loads).toHaveBeenCalledWith('host');
  });

  it('does not load a library for an account that is not a host', async () => {
    const { auth, loads } = setup({ signedIn: false });
    auth.set({ uid: 'guest', isHost: false });
    await flush();
    expect(loads).not.toHaveBeenCalled();
  });
});

describe('an account that is not allowed to host', () => {
  it('says so plainly, makes no party, and offers a different account', async () => {
    const { auth, sync } = setup({ canHost: false });
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/not allowed to host/i);
    expect(screen.getByRole('alert')).toHaveTextContent(/ask the owner/i);
    expect(sync.get('BCDF')).toBeUndefined();
    expect(screen.queryByLabelText('Room code')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use a different account' }));
    await flush();
    expect(auth.current()).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  });
});

describe('the party screen', () => {
  it('shows the join QR for a link that carries the key in the fragment, and the room code', async () => {
    setup();
    await flush();
    const qr = screen.getByAltText('QR code to join the party') as HTMLImageElement;
    const encoded = atob(qr.src.split('base64,')[1]!);
    expect(encoded).toMatch(/\/r\/BCDF#k=[A-Z2-9]{8}$/);
    expect(screen.getByLabelText('Room code')).toHaveTextContent('BCDF');
  });

  it('resumes the saved party after a reload instead of making a new one', async () => {
    resetStores();
    const auth = createFakeAuth(HOST);
    const sync = createMemoryRoomSync(auth, { now: Date.now });
    const created = await sync.createRoom();
    saveSession({ code: created.code, joinKey: created.joinKey });
    const createRoom = vi.spyOn(sync, 'createRoom');
    const ports: Ports = {
      auth, sync, library: createStaticLibrary({ version: 1, songs: [], lists: [] }), links: createFakeLinks(), picks: createMemoryGuestPicks(), createPlayer: () => createFakePlayer(),
    };
    render(<PortsProvider ports={ports}><Stage /></PortsProvider>);
    await flush();
    expect(createRoom).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Room code')).toHaveTextContent('BCDF');
  });

  it('makes a new party when the saved one is gone', async () => {
    resetStores();
    saveSession({ code: 'QQQQ', joinKey: 'ABCDEFGH' });
    const auth = createFakeAuth(HOST);
    const sync = createMemoryRoomSync(auth, { now: Date.now });
    const createRoom = vi.spyOn(sync, 'createRoom');
    render(
      <PortsProvider ports={{ auth, sync, library: createStaticLibrary({ version: 1, songs: [], lists: [] }), links: createFakeLinks(), picks: createMemoryGuestPicks(), createPlayer: () => createFakePlayer() }}>
        <Stage />
      </PortsProvider>,
    );
    await flush();
    expect(createRoom).toHaveBeenCalledTimes(1);
    expect(loadSession()).toMatchObject({ code: 'BCDF' });
  });

  it('deletes the host’s expired parties, keeping the one on screen', async () => {
    const { sync } = setup();
    const removed = vi.spyOn(sync, 'removeExpiredRooms');
    await flush();
    expect(removed).toHaveBeenCalledWith('BCDF');
    expect(sync.get('BCDF')).toBeDefined();
  });

  it('still shows the party when old ones cannot be deleted', async () => {
    const { sync } = setup();
    vi.spyOn(sync, 'removeExpiredRooms').mockRejectedValue(new Error('offline'));
    await flush();
    expect(screen.getByLabelText('Room code')).toHaveTextContent('BCDF');
  });

  it('lists who is up next, by singer and song', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    // Leo is on the Next up card; Mia is in the list.
    const list = screen.getByRole('list');
    expect(within(list).getByText('Mia')).toBeInTheDocument();
    expect(within(list).getByText(/Bohemian Rhapsody/)).toBeInTheDocument();
    expect(within(list).queryByText('Leo')).not.toBeInTheDocument();
  });

  it('shows each singer\'s icon from their phone beside their name, on the card and in the list', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    expect(screen.getByTestId('now-card')).toHaveTextContent('🎸');
    expect(screen.getByTestId('now-card')).not.toHaveTextContent('🥁');
    const mia = within(screen.getByRole('list')).getByText('Mia').closest('li')!;
    expect(mia).toHaveTextContent('🥁');
    expect(mia).not.toHaveTextContent('🎸');
  });

  it('invites guests to scan when nothing is queued', async () => {
    setup();
    await flush();
    expect(screen.getByText(/Nothing queued yet/)).toBeInTheDocument();
  });
});

describe('Start the party', () => {
  it('creates the YouTube player once, inside the player frame, and goes fullscreen', async () => {
    const fullscreen = vi.fn().mockResolvedValue(undefined);
    document.documentElement.requestFullscreen = fullscreen;
    const { createPlayer } = setup();
    await flush();
    expect(createPlayer).not.toHaveBeenCalled();
    expect(screen.getByTestId('player-frame')).toHaveAttribute('hidden');

    await startParty();
    expect(createPlayer).toHaveBeenCalledTimes(1);
    const frame = screen.getByTestId('player-frame');
    expect(frame).not.toHaveAttribute('hidden');
    expect(frame.contains(createPlayer.mock.calls[0]![0])).toBe(true);
    expect(fullscreen).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Start the party' })).not.toBeInTheDocument();
  });

  it('starts with the Enter key, the way a TV remote would', async () => {
    const { createPlayer } = setup();
    await flush();
    fireEvent.keyDown(window, { key: 'Enter' });
    await flush();
    expect(createPlayer).toHaveBeenCalledTimes(1);
  });

  it('keeps the player to itself: nothing but the YouTube mount is inside the frame', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    const frame = screen.getByTestId('player-frame');
    expect(frame.children).toHaveLength(1); // the mount point YouTube fills
    expect(frame).not.toHaveTextContent(/\S/);
    expect(frame.contains(screen.getByAltText('QR code to join the party'))).toBe(false);
    expect(frame.contains(screen.getByTestId('now-card'))).toBe(false);
  });
});

describe('songs brought by link', () => {
  function queueLink(sync: ReturnType<typeof setup>['sync'], name: string, songId: string, title: string) {
    let room = sync.get('BCDF')!;
    const ctx: Context = { now: Date.now(), newId: () => `link${Math.random()}` };
    const j = joinRoom(room, name, { name, avatar: '🎤' }, ctx);
    if (j.ok) room = j.room;
    const res = addSong(room, { uid: name, isHost: false }, { songId, source: 'link', meta: { title, channel: 'Chan' } }, ctx);
    if (!res.ok) throw new Error(res.error);
    sync.set(res.room);
  }

  it('shows a link song by its title and plays it', async () => {
    const { sync, player } = setup();
    await flush();
    queueLink(sync, 'Leo', 'linkvideo01', 'A Song From A Link');
    await startParty();
    expect(screen.getByTestId('now-card')).toHaveTextContent('A Song From A Link');
    await flush(5_000);
    expect(player.loads).toEqual([{ videoId: 'linkvideo01', startSec: 0 }]);
  });

  it('saves a link song that was sung to the end in the host\'s inbox, under the host\'s own id', async () => {
    const { sync, player, picks } = setup();
    await flush();
    queueLink(sync, 'Leo', 'linkvideo01', 'A Song From A Link');
    await startParty();
    await flush(5_000);
    player.duration = 187;
    player.emit.playing();
    player.emit.ended();
    await flush();
    expect(picks.recorded).toEqual([
      { hostUid: 'host', pick: { id: 'linkvideo01', title: 'A Song From A Link', channel: 'Chan', durationSec: 187, sungAt: expect.any(Number), times: 1 } },
    ]);
  });

  it('carries on with the party when the inbox cannot be written', async () => {
    const { sync, player, picks } = setup();
    picks.failWith(new Error('offline'));
    await flush();
    queueLink(sync, 'Leo', 'linkvideo01', 'A Song From A Link');
    queue(sync, 'Mia:vidQueen');
    await startParty();
    await flush(5_000);
    player.emit.ended();
    await flush();
    await flush(5_000);
    expect(player.loads.map((l) => l.videoId)).toEqual(['linkvideo01', 'vidQueen']);
  });

  it('does not save a library song', async () => {
    const { sync, player, picks } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    player.emit.ended();
    await flush();
    expect(picks.recorded).toEqual([]);
  });
});

describe('playing songs', () => {
  it('shows the Next up card, then plays the song and says who is singing', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    const card = screen.getByTestId('now-card');
    expect(card).toHaveTextContent('Next up');
    expect(card).toHaveTextContent('Leo');
    expect(card).toHaveTextContent('Halo');
    expect(player.loads).toEqual([]);

    await flush(5_000);
    expect(screen.getByTestId('now-card')).toHaveTextContent('Now singing');
    expect(player.loads).toEqual([{ videoId: 'vidHalo', startSec: 0 }]);
  });

  it('moves on by itself when a song ends', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    await flush(5_000);
    player.position = 199; // played to the end of a 200 s song
    player.emit.ended();
    await flush();
    expect(screen.getByTestId('now-card')).toHaveTextContent('Mia');
    await flush(5_000);
    expect(player.loads.map((l) => l.videoId)).toEqual(['vidHalo', 'vidQueen']);
    expect(sync.get('BCDF')!.history.map((h) => h.songId)).toEqual(['vidHalo']);
  });

  it('skips a song that cannot be played', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    await flush(5_000);
    player.emit.error(150);
    await flush();
    expect(screen.getByTestId('now-card')).toHaveTextContent('Mia');
    expect(sync.get('BCDF')!.history).toEqual([]);
  });

  it('offers to resume when the browser blocks autoplay', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    expect(screen.queryByRole('button', { name: 'Tap to resume' })).not.toBeInTheDocument();
    act(() => player.emit.autoplayBlocked());
    fireEvent.click(screen.getByRole('button', { name: 'Tap to resume' }));
    expect(player.state).toBe('playing');
    expect(screen.queryByRole('button', { name: 'Tap to resume' })).not.toBeInTheDocument();
  });

  it('pauses, resumes and skips with the remote media keys', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    await flush(5_000);

    fireEvent.keyDown(window, { key: 'MediaPlayPause' });
    await flush();
    expect(player.state).toBe('paused');
    expect(screen.getByTestId('now-card')).toHaveTextContent('Paused');

    fireEvent.keyDown(window, { key: 'MediaPlayPause' });
    await flush();
    expect(player.state).toBe('playing');

    fireEvent.keyDown(window, { key: 'MediaTrackNext' });
    await flush();
    expect(screen.getByTestId('now-card')).toHaveTextContent('Mia');
  });
});

describe('the player log (/stage?debug=1)', () => {
  afterEach(() => window.history.replaceState({}, '', '/'));

  it('is hidden normally', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    expect(screen.queryByLabelText('Player log')).not.toBeInTheDocument();
  });

  it('lists what the player said when the address has ?debug=1, in the side rail', async () => {
    window.history.replaceState({}, '', '/?debug=1');
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    player.position = 12;
    act(() => player.emit.playing());
    const log = screen.getByLabelText('Player log');
    expect(log).toHaveTextContent('load vidHalo');
    expect(log).toHaveTextContent('playing at 12s');
    // The newest line comes first, so it is never the one clipped off the bottom of the rail.
    expect(within(log).getAllByRole('listitem')[0]).toHaveTextContent('playing at 12s');
    expect(screen.getByTestId('player-frame').contains(log)).toBe(false); // never over the player
  });
});

describe('telling the phones the party has started', () => {
  it('marks the room as started when the host presses Start the party', async () => {
    const { sync } = setup();
    await flush();
    expect(sync.get('BCDF')!.started).toBe(false);
    await startParty();
    expect(sync.get('BCDF')!.started).toBe(true);
  });

  it('does not write again when the room is already started (a reload)', async () => {
    const { sync } = setup();
    await flush();
    await startParty();
    cleanup();
    const run = vi.spyOn(sync, 'run');
    const ports = { auth: createFakeAuth(HOST), sync, library: createStaticLibrary({ version: 1, songs: [], lists: [] }), links: createFakeLinks(), picks: createMemoryGuestPicks(), createPlayer: () => createFakePlayer() };
    render(<PortsProvider ports={ports}><Stage /></PortsProvider>);
    await flush();
    await startParty();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('ending the party', () => {
  it('asks twice, then ends the room and forgets the saved party', async () => {
    const { sync } = setup();
    await flush();
    await startParty();
    const endRoom = vi.spyOn(sync, 'endRoom');
    fireEvent.click(screen.getByRole('button', { name: 'End party' }));
    expect(endRoom).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    expect(screen.getByRole('button', { name: 'End party' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'End party' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, end the party' }));
    await flush();
    expect(endRoom).toHaveBeenCalledWith('BCDF');
    expect(loadSession()).toBeNull();
  });

  it('has no End party button before the party has started', async () => {
    setup();
    await flush();
    expect(screen.getByRole('button', { name: 'Start the party' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End party' })).not.toBeInTheDocument();
  });

  it('shows a Party ended screen and makes no new room until asked', async () => {
    const { sync } = setup();
    await flush();
    await startParty();
    const createRoom = vi.spyOn(sync, 'createRoom');
    fireEvent.click(screen.getByRole('button', { name: 'End party' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, end the party' }));
    await flush();
    expect(screen.getByRole('heading', { name: 'Party ended' })).toBeInTheDocument();
    expect(screen.getByTestId('stage')).toHaveTextContent('🎤🎉'); // a little confetti
    expect(screen.queryByLabelText('Room code')).not.toBeInTheDocument();
    expect(createRoom).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Start a new party' }));
    await flush();
    expect(createRoom).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Start the party' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'End party' })).not.toBeInTheDocument();
  });
});

describe('the Start the party button', () => {
  it('has a spotlight icon beside its words, which screen readers skip', async () => {
    setup();
    await flush();
    const button = screen.getByRole('button', { name: 'Start the party' });
    const icon = button.querySelector('svg.spotlight-icon')!;
    expect(icon).toBeInTheDocument();
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('the Now singing card', () => {
  it('shows the song first and the singer under it, like the phones do', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    const card = screen.getByTestId('now-card');
    const song = card.querySelector('.song')!;
    const singer = card.querySelector('.singer')!;
    expect(song).toHaveTextContent('Halo');
    expect(singer).toHaveTextContent('Leo');
    expect(song.compareDocumentPosition(singer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('full screen', () => {
  let fullscreenEl: Element | null;
  const setFullscreen = (el: Element | null) => {
    fullscreenEl = el;
    act(() => void document.dispatchEvent(new Event('fullscreenchange')));
  };
  let request: ReturnType<typeof vi.fn>;
  let exit: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fullscreenEl = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenEl });
    request = vi.fn(async () => {});
    exit = vi.fn(async () => {});
    document.documentElement.requestFullscreen = request as never;
    document.exitFullscreen = exit as never;
  });
  afterEach(() => {
    delete (document as { fullscreenElement?: unknown }).fullscreenElement;
  });

  it('has a button on the page to go full screen', async () => {
    setup();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    expect(request).toHaveBeenCalledOnce();
  });

  it('shows no overlay when not full screen', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    expect(screen.queryByTestId('fs-overlay')).not.toBeInTheDocument();
  });

  it('shows the song and singer, and Up next, in the top right', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    await flush();

    const overlay = screen.getByTestId('fs-overlay');
    expect(screen.getByTestId('stage')).toHaveClass('fullscreen');
    expect(within(overlay).queryByAltText('QR code to join the party')).not.toBeInTheDocument(); // no QR here
    expect(within(overlay).queryByLabelText('Room code')).not.toBeInTheDocument(); // guests cannot join with a code alone
    expect(overlay).toHaveTextContent('Halo');
    expect(overlay).toHaveTextContent('Leo');
    expect(within(overlay).getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(overlay.querySelector('.fs-upnext')).toHaveTextContent('Mia · Bohemian Rhapsody');
    expect(overlay).not.toHaveTextContent('more');
    // It sits beside the player frame, never inside it.
    expect(screen.getByTestId('player-frame').contains(overlay)).toBe(false);
    expect(screen.getByTestId('player-frame')).not.toHaveTextContent(/\S/);
  });

  it('adds the QR and room code to the box while the host has that switched on', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    const show = (videoQr: boolean) => act(async () => {
      await sync.run('BCDF', (r, ctx, actor) => updateSettings(r, actor, { videoQr }, ctx));
    });
    const overlay = screen.getByTestId('fs-overlay');

    await show(true);
    await flush();
    expect(within(overlay).getByAltText('QR code to join the party')).toBeInTheDocument();
    expect(overlay).toHaveTextContent('BCDF');
    expect(overlay).toHaveTextContent('Halo'); // the rest of the box is still there
    expect(screen.getByTestId('player-frame')).not.toHaveTextContent(/\S/);

    await show(false);
    await flush();
    expect(within(overlay).queryByAltText('QR code to join the party')).not.toBeInTheDocument();
    expect(overlay).not.toHaveTextContent('BCDF');
  });

  it('shows only the next song and counts the rest, so the box stays small', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen', 'Leo:vidQueen', 'Mia:vidHalo', 'Leo:vidHalo2', 'Mia:vidQueen2', 'Leo:vidHalo3');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    const overlay = screen.getByTestId('fs-overlay');
    const next = overlay.querySelector('.fs-upnext')!;
    expect(next).toHaveTextContent('Mia · Bohemian Rhapsody');
    expect(within(overlay).queryByRole('listitem')).not.toBeInTheDocument();
    expect(overlay).toHaveTextContent('and 5 more');
  });

  it('says so when nothing is waiting', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    expect(screen.getByTestId('fs-overlay')).toHaveTextContent('Nothing queued yet');
  });

  it('follows the song as it changes', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo', 'Mia:vidQueen');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    player.position = 199;
    player.emit.ended();
    await flush(6_000);
    expect(screen.getByTestId('fs-overlay')).toHaveTextContent('Bohemian Rhapsody');
    expect(screen.getByTestId('fs-overlay')).toHaveTextContent('Mia');
  });

  it('has a button to exit full screen, and goes back to the side rail when it is left', async () => {
    const { sync } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    fireEvent.click(within(screen.getByTestId('fs-overlay')).getByRole('button', { name: 'Exit full screen' }));
    expect(exit).toHaveBeenCalledOnce();
    setFullscreen(null); // the browser confirms
    expect(screen.queryByTestId('fs-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('stage')).not.toHaveClass('fullscreen');
  });

  it('keeps Tap to resume reachable when the browser blocked autoplay', async () => {
    const { sync, player } = setup();
    await flush();
    queue(sync, 'Leo:vidHalo');
    await startParty();
    await flush(5_000);
    setFullscreen(document.documentElement);
    player.emit.autoplayBlocked();
    await flush();
    fireEvent.click(within(screen.getByTestId('fs-overlay')).getByRole('button', { name: 'Tap to resume' }));
    expect(player.state).toBe('playing');
  });
});
