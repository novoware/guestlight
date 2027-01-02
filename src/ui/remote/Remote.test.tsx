import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { addSong, createRoom, joinRoom, startNext, type Context } from '../../core/commands';
import type { Room, Song } from '../../core/model';
import { normalizeArtist } from '../../core/library';
import { createFakePlayer } from '../../adapters/fake-player';
import { createStaticLibrary } from '../../adapters/static-library';
import type { LibraryStore } from '../../ports/LibraryStore';
import { createFakeAuth } from '../../test/fakeAuth';
import { createFakeLinks } from '../../test/fakeLinks';
import { createMemoryGuestPicks } from '../../test/memoryPicks';
import { createMemoryRoomSync, type MemoryRoomSync } from '../../test/memoryRoom';
import { resetStores } from '../hooks/stores';
import { PortsProvider } from '../ports';
import Remote from './Remote';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, vi.fn()], offlineReady: [false, vi.fn()], updateServiceWorker: vi.fn() }),
}));

const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
let ids = 0;
const ctx = (): Context => ({ now: Date.now(), newId: () => `seed${++ids}` });

function song(id: string, title: string, artist: string, language = 'English', durationSec = 200, extra: Partial<Song> = {}): Song {
  return {
    id, title, artist, artistKey: normalizeArtist(artist), language, genres: ['Pop'], durationSec,
    channel: 'Karaoke Co', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: Date.now(), ...extra,
  };
}
const SONGS = [
  song('vidHalo', 'Halo', 'Beyoncé', 'English', 200, { country: 'United States', vocal: 'female', decade: '2000s', artistImage: 'https://example.test/beyonce.jpg' }),
  song('vidQueen', 'Bohemian Rhapsody', 'Queen', 'English', 200, { country: 'United Kingdom', vocal: 'group', decade: '1970s' }),
  song('vidIkaw', 'Ikaw', 'Yeng Constantino', 'Tagalog', 200, { country: 'Philippines', vocal: 'female', decade: '2010s' }),
];

interface Options {
  user?: { uid: string; isHost: boolean } | null;
  room?: (room: Room) => Room;
  noRoom?: boolean;
  path?: string;
  keepStorage?: boolean;
  songs?: Song[];
  library?: LibraryStore;
  links?: ReturnType<typeof createFakeLinks>;
}

function setup(options: Options = {}) {
  resetStores();
  if (!options.keepStorage) localStorage.clear();
  const auth = createFakeAuth(options.user === undefined ? null : options.user);
  const sync: MemoryRoomSync = createMemoryRoomSync(auth, { now: Date.now });
  if (!options.noRoom) {
    let room = createRoom('BCDF', 'host', ctx());
    room = options.room ? options.room(room) : room;
    sync.set(room);
  }
  const library = options.library ?? createStaticLibrary({ version: 1, songs: options.songs ?? SONGS, lists: [] }, Date.now);
  const loads = vi.spyOn(library, 'load');
  const links = options.links ?? createFakeLinks();
  const ports = {
    auth,
    sync,
    library,
    links,
    picks: createMemoryGuestPicks(),
    createPlayer: () => createFakePlayer(),
  };
  render(
    <PortsProvider ports={ports}>
      <MemoryRouter initialEntries={[options.path ?? '/r/BCDF#k=ABCDEFGH']}>
        <Routes>
          <Route path="/r/:code" element={<Remote />} />
        </Routes>
      </MemoryRouter>
    </PortsProvider>,
  );
  return { auth, sync, loads, links };
}

async function join(name = 'Leo') {
  await flush();
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  await flush();
}

// Other guests already in the room, with songs queued.
function withGuests(...entries: string[]) {
  return (room: Room): Room => {
    for (const entry of entries) {
      const [who, songId] = entry.split(':') as [string, string];
      if (!room.singers[who]) {
        const j = joinRoom(room, who, { name: who, avatar: '🎸' }, ctx());
        if (j.ok) room = j.room;
      }
      const a = addSong(room, { uid: who, isHost: false }, { songId, source: 'library' }, ctx());
      if (a.ok) room = a.room;
    }
    return room;
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('joining', () => {
  it('asks for a name and an icon, then shows the party', async () => {
    const { sync } = setup();
    await flush();
    expect(screen.getByRole('heading', { name: 'Join the party' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Join' })).toBeDisabled(); // no name yet
    fireEvent.click(screen.getByRole('button', { name: 'Icon 🦄' }));
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: '  Leo ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    await flush();
    expect(sync.get('BCDF')!.singers['guest']).toMatchObject({ name: 'Leo', avatar: '🦄' });
    expect(screen.getByRole('tab', { name: 'Find' })).toBeInTheDocument();
    expect(screen.getByText('Room BCDF')).toBeInTheDocument();
  });

  it('remembers the name on this phone for next time', async () => {
    setup();
    await join('Mia');
    cleanup();
    setup({ keepStorage: true });
    await flush();
    expect(screen.getByLabelText('Your name')).toHaveValue('Mia');
  });

  it('goes straight to the party for a guest who already joined', async () => {
    setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    expect(screen.queryByRole('heading', { name: 'Join the party' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Now Playing' })).toBeInTheDocument();
  });

  it('says it could not join when there is no such party, without saying why', async () => {
    setup({ noRoom: true });
    await join();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not join/i);
  });

  it('shows a clear message for a link with a bad code', async () => {
    setup({ path: '/r/ABCD' });
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/does not look right/i);
  });
});

describe('the host on their phone', () => {
  it('can sign in with Google from the join screen to get host controls', async () => {
    const { sync, auth } = setup({ room: withGuests('mia:vidQueen') });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /sign in with google/i }));
    await flush();
    expect(auth.current()).toEqual({ uid: 'host', isHost: true });
    // Now the room opens as the host's: join as a singer to add songs, and the controls are there.
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Host' } });
    expect(screen.queryByRole('button', { name: /sign in with google/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    await flush();
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set({ ...started.room, now: { ...started.room.now!, state: 'playing' } }));
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    expect(screen.getByRole('group', { name: 'Host controls' })).toBeInTheDocument();
  });

  it('says so when Google sign-in does not work', async () => {
    const { auth } = setup();
    vi.spyOn(auth, 'signInHost').mockRejectedValue(new Error('popup closed'));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: /sign in with google/i }));
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('popup closed');
  });
});

describe('removing a guest', () => {
  const openMe = async (user: { uid: string; isHost: boolean }) => {
    const made = setup({ user, room: withGuests('mia:vidQueen', 'sam:vidHalo') });
    await flush();
    if (screen.queryByLabelText('Your name') && !screen.queryByRole('tab', { name: 'Me' })) await join('Host');
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    return made;
  };

  it('lets the host remove a guest after one more tap, with their waiting songs, and let them back', async () => {
    const { sync } = await openMe({ uid: 'host', isHost: true });
    fireEvent.click(screen.getByRole('button', { name: 'Remove sam' }));
    expect(sync.get('BCDF')!.banned).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove sam' }));
    await flush();
    expect(sync.get('BCDF')!.banned).toEqual(['sam']);
    expect(sync.get('BCDF')!.queue.map((i) => i.singerUid)).toEqual(['mia']);
    expect(screen.queryByRole('button', { name: 'Remove sam' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Let sam back in' }));
    await flush();
    expect(sync.get('BCDF')!.banned).toEqual([]);
    expect(screen.getByRole('button', { name: 'Remove sam' })).toBeInTheDocument();
  });

  it('never offers to remove the host', async () => {
    await openMe({ uid: 'host', isHost: true });
    expect(screen.queryByRole('button', { name: 'Remove Host' })).not.toBeInTheDocument();
  });

  it('is not offered to guests', async () => {
    await openMe({ uid: 'mia', isHost: false });
    expect(screen.queryByRole('button', { name: /^Remove sam/ })).not.toBeInTheDocument();
  });
});

describe('when the party ends', () => {
  it('tells a guest who was in it, instead of showing the join screen again', async () => {
    const { sync } = setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    expect(screen.getByRole('tab', { name: 'Find' })).toBeInTheDocument();
    await act(async () => {
      await sync.endRoom('BCDF');
    });
    await flush();
    expect(screen.getByRole('heading', { name: 'This party has ended' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
  });

  it('is centered on the screen and has some confetti', async () => {
    const { sync } = setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    await act(async () => {
      await sync.endRoom('BCDF');
    });
    await flush();
    const page = screen.getByTestId('remote');
    expect(page).toHaveClass('ended'); // styled to sit in the middle of the screen
    expect(page).toHaveTextContent('🎤🎉');
    expect(page).toHaveTextContent('Thanks for singing!');
  });
});

describe('waiting for the host', () => {
  it('says so until Stage starts the party, and still lets guests add songs', async () => {
    const { sync } = setup();
    await join();
    expect(screen.getByRole('status')).toHaveTextContent(/waiting for the host/i);
    fireEvent.click(screen.getByRole('button', { name: 'Add Halo' }));
    await flush();
    expect(sync.get('BCDF')!.queue).toHaveLength(1);

    act(() => sync.set({ ...sync.get('BCDF')!, started: true, rev: sync.get('BCDF')!.rev + 1 }));
    await flush();
    expect(screen.queryByText(/waiting for the host/i)).not.toBeInTheDocument();
  });
});

describe('loading the library', () => {
  // A library belongs to a host, and the phone learns whose from the room it is in.
  it("loads the room's host's library, once, and shows its songs", async () => {
    const { loads } = setup();
    await join();
    expect(loads).toHaveBeenCalledTimes(1);
    expect(loads).toHaveBeenCalledWith('host');
    expect(screen.getByText('Halo')).toBeInTheDocument();
  });

  it('does not load a library when there is no such room', async () => {
    const { loads } = setup({ noRoom: true });
    await flush();
    expect(loads).not.toHaveBeenCalled();
  });
});

// The host adds songs in Studio while a party is on; guests tap Refresh songs to get them.
describe('refreshing the song list', () => {
  const MORE = [...SONGS, song('vidNew', 'Brand New Song', 'New Singer')];
  const snapshot = (songs: Song[], version: number) => ({ version, songs, lists: [] });
  const openMe = async () => {
    await join();
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
  };
  const tapRefresh = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Refresh songs' }));
    await flush();
  };

  it('brings in songs the host added, and says how many', async () => {
    const library: LibraryStore = { load: vi.fn().mockResolvedValueOnce(snapshot(SONGS, 1)).mockResolvedValueOnce(snapshot(MORE, 2)) };
    setup({ library });
    await openMe();
    await tapRefresh();
    expect(screen.getByTestId('refresh-status')).toHaveTextContent('1 song added');
    fireEvent.click(screen.getByRole('tab', { name: 'Find' }));
    expect(screen.getByText('Brand New Song')).toBeInTheDocument();
  });

  it('says when songs were taken away too', async () => {
    const library: LibraryStore = { load: vi.fn().mockResolvedValueOnce(snapshot(MORE, 2)).mockResolvedValueOnce(snapshot(SONGS.slice(0, 2), 3)) };
    setup({ library });
    await openMe();
    await tapRefresh();
    expect(screen.getByTestId('refresh-status')).toHaveTextContent('2 songs removed');
  });

  it('says so when nothing changed', async () => {
    const library: LibraryStore = { load: vi.fn().mockResolvedValue(snapshot(SONGS, 1)) };
    setup({ library });
    await openMe();
    await tapRefresh();
    expect(screen.getByTestId('refresh-status')).toHaveTextContent('up to date');
  });

  it('keeps the songs it has, and says so, when it cannot reach the library', async () => {
    const library: LibraryStore = { load: vi.fn().mockResolvedValueOnce(snapshot(SONGS, 1)).mockRejectedValueOnce(new Error('offline')) };
    setup({ library });
    await openMe();
    await tapRefresh();
    expect(screen.getByTestId('refresh-status')).toHaveTextContent("Couldn't refresh");
    fireEvent.click(screen.getByRole('tab', { name: 'Find' }));
    expect(screen.getByText('Halo')).toBeInTheDocument(); // the list did not go empty
  });

  it('shows Refreshing while it works and the songs stay on screen', async () => {
    let finish: (value: ReturnType<typeof snapshot>) => void = () => {};
    const slow = new Promise<ReturnType<typeof snapshot>>((resolve) => (finish = resolve));
    const library: LibraryStore = { load: vi.fn().mockResolvedValueOnce(snapshot(SONGS, 1)).mockReturnValueOnce(slow) };
    setup({ library });
    await openMe();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh songs' }));
    await flush();
    expect(screen.getByTestId('refresh-status')).toHaveTextContent('Refreshing');
    expect(screen.getByRole('button', { name: 'Refresh songs' })).toBeDisabled(); // no double taps
    finish(snapshot(MORE, 2));
    await flush();
    expect(screen.getByTestId('refresh-status')).toHaveTextContent('1 song added');
  });
});

describe('Find', () => {
  it('lists the library and adds a song to the room in the guest’s name', async () => {
    const { sync } = setup();
    await join();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Add Bohemian Rhapsody' }));
    await flush();
    const queued = sync.get('BCDF')!.queue;
    expect(queued).toMatchObject([{ songId: 'vidQueen', singerUid: 'guest', source: 'library' }]);
    expect(screen.getByRole('button', { name: 'Bohemian Rhapsody added' })).toBeDisabled();
  });

  it('searches by title or singer, ignoring accents', async () => {
    setup();
    await join();
    fireEvent.change(screen.getByLabelText('Search songs'), { target: { value: 'beyonce' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Halo')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search songs'), { target: { value: 'zzz' } });
    expect(screen.getByText(/No songs match/)).toBeInTheDocument();
  });

  it('narrows by language', async () => {
    setup();
    await join();
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'Tagalog' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Ikaw')).toBeInTheDocument();
  });

  it('lists songs alphabetically by title, under a heading for each letter', async () => {
    setup();
    await join();
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('strong')!.textContent)).toEqual(['Bohemian Rhapsody', 'Halo', 'Ikaw']);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['B', 'H', 'I']);
  });

  it('lists the decades newest first, and narrows by country', async () => {
    setup();
    await join();
    const decades = within(screen.getByLabelText('Decade')).getAllByRole('option').map((o) => o.textContent);
    expect(decades).toEqual(['Any', '2010s', '2000s', '1970s']);
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'United Kingdom' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Bohemian Rhapsody')).toBeInTheDocument();
  });

  it('offers an A-Z index for a long list, and jumps to a letter', async () => {
    const many = Array.from({ length: 30 }, (_, i) => song(`v${String(i).padStart(10, '0')}`, `${String.fromCharCode(65 + (i % 26))}${i} song`, 'Someone'));
    setup({ songs: many });
    await join();
    const index = screen.getByRole('navigation', { name: 'Jump to letter' });
    const scrollTo = vi.fn();
    Element.prototype.scrollIntoView = scrollTo;
    fireEvent.click(within(index).getByRole('button', { name: 'Jump to C' }));
    expect(scrollTo).toHaveBeenCalledOnce();
    expect(scrollTo.mock.contexts[0]).toBe(document.getElementById('letter-C'));
  });

  it('has no A-Z index for a short list', async () => {
    setup();
    await join();
    expect(screen.queryByRole('navigation', { name: 'Jump to letter' })).not.toBeInTheDocument();
  });

  it('explains the limit in plain words when a guest asks for too many', async () => {
    const { sync } = setup();
    await join();
    const room = sync.get('BCDF')!;
    sync.set({ ...room, settings: { ...room.settings, maxPerGuest: 1 }, rev: room.rev + 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Add Halo' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Add Ikaw' }));
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent('You can have 1 songs in the list at once');
    expect(sync.get('BCDF')!.queue).toHaveLength(1);
  });
});

describe('Now Playing', () => {
  const open = async (options: Options = {}) => {
    const r = setup(options);
    await join();
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    return r;
  };

  it('tells a guest where they are in line and about when they sing', async () => {
    await open({ room: withGuests('mia:vidQueen', 'sam:vidHalo') });
    fireEvent.click(screen.getByRole('tab', { name: 'Find' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Ikaw' }));
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    // Nothing is playing: mia's 200 s song and sam's 200 s song, plus a 5 s card each, come first.
    expect(screen.getByTestId('my-place')).toHaveTextContent("You're 3rd, in about 7 min.");
  });

  it('says "singing now" for the song that is playing', async () => {
    const { sync } = setup({ user: { uid: 'mia', isHost: false }, room: withGuests('mia:vidQueen') });
    await flush();
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set({ ...started.room, now: { ...started.room.now!, state: 'playing' } }));
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    expect(screen.getByTestId('my-place')).toHaveTextContent("You're singing now!");
  });

  it('lets a guest move and remove any waiting song, never the one playing', async () => {
    const { sync } = setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo', 'mia:vidQueen', 'sam:vidIkaw') });
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    const titles = () => within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.querySelector('strong')!.textContent);
    expect(titles()).toEqual(['Halo', 'Bohemian Rhapsody', 'Ikaw']);

    fireEvent.click(screen.getByRole('button', { name: 'Move Ikaw up' }));
    await flush();
    expect(titles()).toEqual(['Halo', 'Ikaw', 'Bohemian Rhapsody']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bohemian Rhapsody' })); // someone else's
    await flush();
    expect(titles()).toEqual(['Halo', 'Ikaw']);
    expect(sync.get('BCDF')!.counts).toEqual({ guest: 1, sam: 1 });

    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set(started.room));
    expect(screen.queryByRole('button', { name: 'Remove Halo' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move Ikaw up' })).toBeDisabled(); // cannot go in front of the song playing
  });

  it('shows no host controls to a guest', async () => {
    await open();
    expect(screen.queryByRole('group', { name: 'Host controls' })).not.toBeInTheDocument();
  });

  it('gives the host’s phone pause, resume and skip', async () => {
    const { sync } = setup({ user: { uid: 'host', isHost: true }, room: withGuests('mia:vidQueen') });
    await join('Host');
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set({ ...started.room, now: { ...started.room.now!, state: 'playing' } }));
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    const group = screen.getByRole('group', { name: 'Host controls' });
    fireEvent.click(within(group).getByRole('button', { name: 'Pause' }));
    await flush();
    expect(sync.get('BCDF')!.control).toMatchObject({ cmd: 'pause', by: 'host' });
    fireEvent.click(within(group).getByRole('button', { name: 'Skip' }));
    await flush();
    expect(sync.get('BCDF')!.control).toMatchObject({ cmd: 'skip' });
  });

  it('lets the singer of the song playing stop it, after a second tap, and nobody else', async () => {
    const { sync } = setup({ user: { uid: 'mia', isHost: false }, room: withGuests('mia:vidQueen', 'sam:vidHalo') });
    await flush();
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set({ ...started.room, now: { ...started.room.now!, state: 'playing' } }));
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));

    fireEvent.click(screen.getByRole('button', { name: 'Stop my song' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep singing' }));
    expect(sync.get('BCDF')!.control).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop my song' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, stop my song' }));
    await flush();
    expect(sync.get('BCDF')!.control).toMatchObject({ cmd: 'skip', by: 'mia', itemId: sync.get('BCDF')!.queue[0]!.id });
  });

  it('does not offer Stop my song to someone whose song is not playing', async () => {
    const { sync } = setup({ user: { uid: 'sam', isHost: false }, room: withGuests('mia:vidQueen', 'sam:vidHalo') });
    await flush();
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set({ ...started.room, now: { ...started.room.now!, state: 'playing' } }));
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    expect(screen.queryByRole('button', { name: 'Stop my song' })).not.toBeInTheDocument();
  });

  it('offers Sing again for songs that were sung', async () => {
    const { sync } = setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    const room = sync.get('BCDF')!;
    act(() =>
      sync.set({
        ...room,
        queue: [],
        counts: {},
        history: [{ songId: 'vidQueen', singerUid: 'mia', endedAt: 1 }],
        rev: room.rev + 1,
      }),
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sing Bohemian Rhapsody again' }));
    await flush();
    expect(sync.get('BCDF')!.queue).toMatchObject([{ songId: 'vidQueen', singerUid: 'guest' }]);
  });

  it('warns when the TV looks offline', async () => {
    const { sync } = setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    const long = Date.now() - 20 * 60_000;
    act(() => sync.set({ ...started.room, started: true, now: { ...started.room.now!, state: 'playing', startedAt: long } }));
    await flush(10_000); // the clock ticks
    expect(screen.getByRole('status')).toHaveTextContent(/TV looks offline/i);
  });
});

describe('Me', () => {
  it('changes the name and icon in the room, and lists my songs', async () => {
    const { sync } = setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    expect(screen.getByText('1 of 10 in the list')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Leo B' } });
    fireEvent.click(screen.getByRole('button', { name: 'Icon 🐯' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await flush();
    expect(sync.get('BCDF')!.singers['guest']).toMatchObject({ name: 'Leo B', avatar: '🐯' });
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Halo from my songs' }));
    await flush();
    expect(sync.get('BCDF')!.queue).toHaveLength(0);
  });
});

describe('Browse', () => {
  const open = async (options: Options = {}) => {
    const r = setup(options);
    await join();
    fireEvent.click(screen.getByRole('tab', { name: 'Browse' }));
    return r;
  };

  it('goes from country to voice to singer to songs, with big buttons', async () => {
    const { sync } = await open();
    expect(screen.getByRole('heading', { name: 'Where is the singer from?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'United States, 1 song' })).toHaveTextContent('🇺🇸');
    expect(screen.getByRole('button', { name: 'Philippines, 1 song' })).toHaveTextContent('🇵🇭');
    fireEvent.click(screen.getByRole('button', { name: 'United States, 1 song' }));

    expect(screen.getByRole('heading', { name: 'What kind of voice?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Group/ })).not.toBeInTheDocument(); // none in the USA
    fireEvent.click(screen.getByRole('button', { name: 'Female, 1 song' }));

    expect(screen.getByRole('heading', { name: 'Pick a singer' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Beyoncé, 1 song' }));

    expect(screen.getByRole('heading', { name: 'Pick a song' })).toBeInTheDocument();
    const row = screen.getByText('Halo').closest('li')!;
    const thumb = row.querySelector('img')!;
    expect(thumb).toHaveAttribute('src', 'https://i.ytimg.com/vi/vidHalo/mqdefault.jpg');
    expect(thumb).toHaveAttribute('loading', 'lazy');
    fireEvent.click(screen.getByRole('button', { name: 'Add Halo' }));
    await flush();
    expect(sync.get('BCDF')!.queue).toMatchObject([{ songId: 'vidHalo', singerUid: 'guest' }]);
  });

  it('shows a singer photo that loads lazily, and initials when there is none', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'All countries' }));
    fireEvent.click(screen.getByRole('button', { name: 'Any voice' }));
    const photo = screen.getByRole('button', { name: 'Beyoncé, 1 song' }).querySelector('img')!;
    expect(photo).toHaveAttribute('src', 'https://example.test/beyonce.jpg');
    expect(photo).toHaveAttribute('loading', 'lazy');
    const queen = screen.getByRole('button', { name: 'Queen, 1 song' });
    expect(queen.querySelector('img')).toBeNull();
    expect(queen).toHaveTextContent('Q');
  });

  it('lets you go back to an earlier step from the choices at the top', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Philippines, 1 song' }));
    expect(screen.getByRole('heading', { name: 'What kind of voice?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Philippines/ }));
    expect(screen.getByRole('heading', { name: 'Where is the singer from?' })).toBeInTheDocument();
  });

  it('skips the steps a library has no tags for', async () => {
    await open({ songs: [song('plain000001', 'Plain Song', 'Nobody')] });
    expect(screen.getByRole('heading', { name: 'Pick a singer' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nobody, 1 song' }));
    expect(screen.getByText('Plain Song')).toBeInTheDocument();
  });
});

describe('holding the arrows', () => {
  const titles = () => within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.querySelector('strong')!.textContent);
  const five = [
    song('vidA00000001', 'Alpha', 'A'),
    song('vidB00000001', 'Bravo', 'B'),
    song('vidC00000001', 'Charlie', 'C'),
    song('vidD00000001', 'Delta', 'D'),
    song('vidE00000001', 'Echo', 'E'),
  ];
  const open = async () => {
    const r = setup({
      user: { uid: 'a', isHost: false },
      songs: five,
      room: withGuests('a:vidA00000001', 'b:vidB00000001', 'c:vidC00000001', 'd:vidD00000001', 'e:vidE00000001'),
    });
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    return r;
  };
  const hold = async (name: string, ms: number) => {
    const button = screen.getByRole('button', { name });
    fireEvent.pointerDown(button);
    await flush(ms);
    fireEvent.pointerUp(button);
    fireEvent.click(button); // the browser sends the click that ends a press
    await flush();
  };

  it('moves a song one place on a tap', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Move Delta up' }));
    await flush();
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Delta', 'Charlie', 'Echo']);
  });

  it('sends a song to the top when the up arrow is held for 3 seconds', async () => {
    await open();
    await hold('Move Delta up', 3_000);
    expect(titles()).toEqual(['Delta', 'Alpha', 'Bravo', 'Charlie', 'Echo']);
  });

  it('sends a song to the bottom when the down arrow is held for 3 seconds', async () => {
    await open();
    await hold('Move Bravo down', 3_000);
    expect(titles()).toEqual(['Alpha', 'Charlie', 'Delta', 'Echo', 'Bravo']);
  });

  it('counts a shorter press as a tap, one place only', async () => {
    await open();
    await hold('Move Delta up', 1_000);
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Delta', 'Charlie', 'Echo']);
  });

  it('stops short of the song that is playing', async () => {
    const { sync } = await open();
    const started = startNext(sync.get('BCDF')!, { uid: 'host', isHost: true }, ctx());
    if (!started.ok) throw new Error(started.error);
    act(() => sync.set({ ...started.room, now: { ...started.room.now!, state: 'playing' } }));
    await hold('Move Echo up', 3_000);
    expect(titles()).toEqual(['Alpha', 'Echo', 'Bravo', 'Charlie', 'Delta']);
  });

  it('does nothing if the finger slides off before 3 seconds', async () => {
    await open();
    const button = screen.getByRole('button', { name: 'Move Delta up' });
    fireEvent.pointerDown(button);
    await flush(1_500);
    fireEvent.pointerLeave(button);
    await flush(3_000);
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']);
  });

  it('tells people about it once the list is long', async () => {
    await open();
    expect(screen.getByText(/Hold for 3 seconds/)).toBeInTheDocument();
  });
});

describe('turn order', () => {
  const hostRoom = (room: Room): Room => {
    const j = joinRoom(room, 'host', { name: 'Hugo', avatar: '🎤' }, ctx());
    return j.ok ? j.room : room;
  };

  it('starts as first come, first served, and the host can switch to fair turns and back', async () => {
    const { sync } = setup({ user: { uid: 'host', isHost: true }, room: hostRoom });
    await flush();
    expect(sync.get('BCDF')!.settings.rotation).toBe('fifo');
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    expect(screen.getByRole('radio', { name: 'First come, first served' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'Fair turns (round robin)' }));
    await flush();
    expect(sync.get('BCDF')!.settings.rotation).toBe('round-robin');
    expect(screen.getByRole('radio', { name: 'Fair turns (round robin)' })).toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: 'First come, first served' }));
    await flush();
    expect(sync.get('BCDF')!.settings.rotation).toBe('fifo');
  });

  it('is not shown to guests', async () => {
    setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});

describe('adding a song by link', () => {
  const ID = 'Q1w2E3r4T5y';
  const LINK = `https://youtu.be/${ID}`;
  const guest = { uid: 'guest', isHost: false };
  const inRoom = (extra: (room: Room) => Room = (r) => r) => (room: Room): Room => extra(withGuests('guest:vidHalo')(room));
  const good = { ok: true as const, title: 'Some Song (Lyrics)', channel: 'Some Channel' };

  const open = async (options: Partial<Options> = {}) => {
    const made = setup({ user: guest, room: inRoom(), ...options });
    await flush();
    return made;
  };
  const check = async (text: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Paste a YouTube link' }));
    await flush();
    fireEvent.change(screen.getByLabelText('YouTube link'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Check link' }));
    await flush();
  };
  const clipboard = (text: string | Error) =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: vi.fn(async () => { if (text instanceof Error) throw text; return text; }) },
    });
  afterEach(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));

  it('checks the link with YouTube, shows the title, and adds it to Now Playing marked as from a link', async () => {
    const { sync, links } = await open({ links: createFakeLinks({ [ID]: good }) });
    await check(`Look at this ${LINK}`);
    expect(links.asked).toEqual([ID]);
    expect(screen.getByText('Some Song (Lyrics)')).toBeInTheDocument();
    expect(screen.getByText(/Some Channel/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add to Now Playing' }));
    await flush();
    const item = sync.get('BCDF')!.queue.find((i) => i.songId === ID)!;
    expect(item).toMatchObject({ source: 'link', singerUid: 'guest', meta: { title: 'Some Song (Lyrics)', channel: 'Some Channel' } });
    expect(screen.queryByLabelText('YouTube link')).not.toBeInTheDocument(); // the panel closes
    fireEvent.click(screen.getByRole('tab', { name: 'Now Playing' }));
    expect(screen.getByText('Some Song (Lyrics)')).toBeInTheDocument();
    expect(screen.getByText(/from link/)).toBeInTheDocument();
  });

  it('does not warn about the title: whether it is karaoke is for the guest to judge', async () => {
    await open({ links: createFakeLinks({ [ID]: { ok: true, title: 'Queen - Official Music Video', channel: 'Queen' } }) });
    await check(LINK);
    expect(screen.getByText('Queen - Official Music Video')).toBeInTheDocument();
    expect(screen.queryByText(/karaoke/i)).not.toBeInTheDocument();
  });

  it('reads the clipboard when the button is tapped and checks a link found there', async () => {
    clipboard(LINK);
    const { links } = await open({ links: createFakeLinks({ [ID]: good }) });
    fireEvent.click(screen.getByRole('button', { name: 'Paste a YouTube link' }));
    await flush();
    expect(links.asked).toEqual([ID]);
    expect(screen.getByLabelText('YouTube link')).toHaveValue(LINK);
    expect(screen.getByRole('button', { name: 'Add to Now Playing' })).toBeInTheDocument();
  });

  it('leaves the box empty when the clipboard has no link, or the browser will not share it', async () => {
    clipboard('just some words');
    const { links } = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Paste a YouTube link' }));
    await flush();
    expect(screen.getByLabelText('YouTube link')).toHaveValue('');
    expect(links.asked).toEqual([]);
    cleanup();
    clipboard(new Error('denied'));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Paste a YouTube link' }));
    await flush();
    expect(screen.getByLabelText('YouTube link')).toBeInTheDocument();
  });

  it('adds the library version, with no YouTube check, for a video the library has', async () => {
    const lib: Song = { id: ID, title: 'Library Version', artist: 'Some Singer', artistKey: normalizeArtist('Some Singer'), language: 'English', genres: [], durationSec: 200, channel: 'KC', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: Date.now() };
    const { sync, links } = await open({ songs: [...SONGS, lib] });
    await check(LINK);
    expect(links.asked).toEqual([]);
    expect(screen.getByText(/is already in the library/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Now Playing' }));
    await flush();
    expect(sync.get('BCDF')!.queue.find((i) => i.songId === ID)).toMatchObject({ source: 'library' });
  });

  it.each([
    ['something that is not a link', 'hello there', /does not look like a link/],
    ['a link from another site', 'https://example.com/watch?v=Q1w2E3r4T5y', /not from YouTube/],
    ['a playlist', 'https://www.youtube.com/playlist?list=PL123', /not a single video/],
  ])('explains %s without asking YouTube', async (_what, text, message) => {
    const { links } = await open();
    await check(text);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(links.asked).toEqual([]);
  });

  it.each([
    ['not-found' as const, /cannot find that video/],
    ['not-embeddable' as const, /does not allow it to play outside YouTube/],
    ['unavailable' as const, /Could not reach YouTube/],
  ])('says why a video cannot be added (%s) and offers no Add button', async (reason, message) => {
    await open({ links: createFakeLinks({ [ID]: { ok: false, reason } }) });
    await check(LINK);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: 'Add to Now Playing' })).not.toBeInTheDocument();
  });

  it('shows that it is checking while YouTube answers, and only the latest check counts', async () => {
    const links = createFakeLinks({ [ID]: good });
    const release = links.hold();
    await open({ links });
    await check(LINK);
    expect(screen.getByText('Checking the link…')).toBeInTheDocument();
    release();
    await flush();
    expect(screen.queryByText('Checking the link…')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to Now Playing' })).toBeInTheDocument();
  });

  it('tells the guest when they already have that song in the list', async () => {
    const { sync } = await open({ links: createFakeLinks({ [ID]: good }) });
    await check(LINK);
    fireEvent.click(screen.getByRole('button', { name: 'Add to Now Playing' }));
    await flush();
    await check(LINK);
    fireEvent.click(screen.getByRole('button', { name: 'Add to Now Playing' }));
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/already have that song/);
    expect(sync.get('BCDF')!.queue.filter((i) => i.songId === ID)).toHaveLength(1);
  });

  it('closes with Cancel and forgets what was typed', async () => {
    await open();
    await check('hello');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('YouTube link')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Paste a YouTube link' }));
    await flush();
    expect(screen.getByLabelText('YouTube link')).toHaveValue('');
  });

  it('is not offered when the host has turned links off', async () => {
    await open({ room: inRoom((r) => ({ ...r, settings: { ...r.settings, allowLinks: false } })) });
    expect(screen.queryByRole('button', { name: 'Paste a YouTube link' })).not.toBeInTheDocument();
    expect(screen.getByText(/host has turned off adding songs by link/)).toBeInTheDocument();
  });

  it('is offered even before the host has any songs', async () => {
    await open({ songs: [] });
    expect(screen.getByText(/has not added any songs yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Paste a YouTube link' })).toBeInTheDocument();
  });
});

describe('the host\'s link settings', () => {
  const hostRoom = (room: Room): Room => {
    const j = joinRoom(room, 'host', { name: 'Hugo', avatar: '🎤' }, ctx());
    return j.ok ? j.room : room;
  };
  const goToMe = async () => {
    setup({ user: { uid: 'host', isHost: true }, room: hostRoom });
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
  };

  it('lets the host turn links off and on', async () => {
    await goToMe();
    const box = screen.getByRole('checkbox', { name: /Let guests add songs by pasting a YouTube link/ });
    expect(box).toBeChecked(); // on by default
    fireEvent.click(box);
    await flush();
    expect(screen.getByRole('checkbox', { name: /Let guests add songs/ })).not.toBeChecked();
    expect(screen.getByLabelText('Longest song from a link')).toBeDisabled();
  });

  it('lets the host choose the longest link song, 10 minutes to start with', async () => {
    await goToMe();
    const select = screen.getByLabelText('Longest song from a link') as HTMLSelectElement;
    expect(select.value).toBe('600');
    fireEvent.change(select, { target: { value: '300' } });
    await flush();
    expect((screen.getByLabelText('Longest song from a link') as HTMLSelectElement).value).toBe('300');
  });

  it('is not shown to guests', async () => {
    setup({ user: { uid: 'guest', isHost: false }, room: withGuests('guest:vidHalo') });
    await flush();
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    expect(screen.queryByRole('checkbox', { name: /Let guests add songs/ })).not.toBeInTheDocument();
  });
});

describe('the host’s QR on the video', () => {
  const openMe = async (user: { uid: string; isHost: boolean }) => {
    const { sync } = setup({ user, room: (room) => {
      const j = joinRoom(room, 'host', { name: 'Hugo', avatar: '🎤' }, ctx());
      return j.ok ? j.room : room;
    } });
    // The host is already in the party; a guest has to join first.
    if (user.isHost) await flush();
    else await join('Sam');
    fireEvent.click(screen.getByRole('tab', { name: 'Me' }));
    return sync;
  };
  const box = () => screen.queryByRole('checkbox', { name: 'Show the join QR code on the video in full screen' });

  it('is off until the host ticks it, and can be switched off again', async () => {
    const sync = await openMe({ uid: 'host', isHost: true });
    expect(box()).not.toBeChecked();
    fireEvent.click(box()!);
    await flush();
    expect(sync.get('BCDF')!.settings.videoQr).toBe(true);
    fireEvent.click(box()!);
    await flush();
    expect(sync.get('BCDF')!.settings.videoQr).toBe(false);
  });

  it('is not offered to guests', async () => {
    await openMe({ uid: 'g1', isHost: false });
    expect(box()).not.toBeInTheDocument();
  });
});
