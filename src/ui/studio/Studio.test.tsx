import { linked } from '../../core/libraryEdit';
import { createFakePhotos } from '../../test/fakePhotos';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { normalizeArtist } from '../../core/library';
import type { LibraryData } from '../../core/libraryEdit';
import { libraryToJson, songsToCsv } from '../../core/libraryTransfer';
import type { Song } from '../../core/model';
import { CuratorError } from '../../ports/Curator';
import { createFakeAuth } from '../../test/fakeAuth';
import type { YouTubeVideo } from '../../core/youtubeVideo';
import { createFakePlayer } from '../../adapters/fake-player';
import { YouTubeError } from '../../ports/YouTubeData';
import { createFakeYouTube, createMemorySettings } from '../../test/fakeYouTube';
import { createMemoryLibraryWriter } from '../../test/memoryLibrary';
import { createFakeCurator } from '../../test/fakeCurator';
import { createFakeBackup } from '../../test/fakeBackup';
import { createMemoryGuestPicks } from '../../test/memoryPicks';
import type { GuestPick } from '../../core/linkSongs';
import { resetStores } from '../hooks/stores';
import Studio from './Studio';
import { StudioPortsProvider, type StudioPorts } from './studioPorts';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, vi.fn()], offlineReady: [false, vi.fn()], updateServiceWorker: vi.fn() }),
}));

const NOW = Date.UTC(2026, 11, 22);
const flush = () => act(async () => void (await Promise.resolve()));
const song = (id: string, title: string, artist: string, extra: Partial<Song> = {}): Song => ({
  id, title, artist, artistKey: normalizeArtist(artist), language: 'English', genres: ['Pop'], durationSec: 200,
  channel: 'Karaoke Co', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: NOW, ...extra,
});
const A = 'aaaaaaaaaaa';
const B = 'bbbbbbbbbbb';
const C = 'ccccccccccc';
const D = 'ddddddddddd';
const library = (): LibraryData => ({
  songs: [
    song(A, 'Alpha', 'The Beatles'),
    song(B, 'Bravo', 'Beatles', { genres: ['Rock'] }),
    song(C, 'Charlie', 'Queen', { country: 'United Kingdom', vocal: 'group' }),
  ],
  lists: [{ id: 'l1', name: 'Favorites', songIds: [A, C] }],
});

function setup(
  options: { user?: { uid: string; isHost: boolean } | null; library?: LibraryData; starter?: string; videos?: YouTubeVideo[]; picks?: GuestPick[]; key?: string; settings?: Record<string, string>; ai?: ReturnType<typeof createFakeCurator>; backup?: ReturnType<typeof createFakeBackup> } = {},
) {
  resetStores();
  const auth = createFakeAuth(options.user === undefined ? { uid: 'host', isHost: true } : options.user);
  const writer = createMemoryLibraryWriter(options.library ?? library());
  let n = 0;
  const download = vi.fn();
  const youtube = createFakeYouTube(options.videos ?? []);
  const settings = createMemorySettings(options.settings ?? (options.key ? { youtubeKey: options.key } : {}));
  const player = createFakePlayer();
  const picks = createMemoryGuestPicks({ host: options.picks ?? [] });
  const keysUsed: string[] = [];
  const ports: StudioPorts = {
    auth,
    writer,
    backup: options.backup?.backup ?? null,
    newId: () => `new${++n}`,
    now: () => NOW,
    download,
    picks,
    settings,
    youtube: (apiKey) => {
      keysUsed.push(apiKey);
      return youtube;
    },
    createPlayer: () => player,
    photos: createFakePhotos().photos, curator: () => (options.ai ?? createFakeCurator()).curator,
    aiDefaults: { gemini: 'model-1', claude: 'model-2', openai: 'model-3' },
    loadStarter: async () => options.starter ?? libraryToJson({ songs: [song(D, 'Starter Song', 'Starter Singer')], lists: [] }),
  };
  render(
    <StudioPortsProvider ports={ports}>
      <Studio />
    </StudioPortsProvider>,
  );
  return { auth, writer, download, youtube, settings, player, keysUsed, picks };
}

afterEach(cleanup);

// The songs in the main list (the broken-songs section repeats broken ones, so it is left out).
const titles = () =>
  [...document.querySelectorAll('.studio-songs > li')].map((li) => within(li as HTMLElement).queryByRole('heading')?.textContent ?? '').filter(Boolean);
const rowOf = (title: string) => screen.getByRole('checkbox', { name: `Select ${title}` });
// The genres chosen in an open song form, as the chips show them.
const chips = () => within(screen.getByRole('group', { name: 'Genres' })).queryAllByRole('listitem').map((li) => li.textContent!.replace('×', ''));
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const status = () => screen.getByTestId('publish-status').textContent;
const goTo = (tab: string) => {
  if (tab === 'Guest picks') goTo('Add songs'); // one of the ways of adding
  fireEvent.click(screen.getByRole('tab', { name: tab }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const chooseFile = async (label: string, name: string, text: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { files: [new File([text], name)] } });
  await waitFor(() => expect(screen.getByTestId('import-preview')).toBeInTheDocument());
};

describe('getting in', () => {
  it('asks the host to sign in with Google, then opens their library', async () => {
    const { auth } = setup({ user: null });
    await flush();
    expect(screen.queryByRole('tab', { name: 'Songs' })).not.toBeInTheDocument();
    click('Sign in with Google');
    await flush();
    expect(auth.current()).toEqual({ uid: 'host', isHost: true });
    expect(await screen.findByRole('tab', { name: 'Songs' })).toBeInTheDocument();
  });

  it('does not open for a guest account', async () => {
    setup({ user: { uid: 'guest', isHost: false } });
    await flush();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Songs' })).not.toBeInTheDocument();
  });

  it('shows the songs of the published library, by title, with its version', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(status()).toMatch(/Everything is published \(version 1\)/);
  });

  it('says what went wrong, and offers another try, when the library cannot be read', async () => {
    resetStores();
    const auth = createFakeAuth({ uid: 'host', isHost: true });
    const writer = createMemoryLibraryWriter(library());
    const read = vi.spyOn(writer, 'read').mockRejectedValueOnce(new Error('offline'));
    render(
      <StudioPortsProvider ports={{ auth, writer, backup: null, newId: () => 'x', now: () => NOW, download: vi.fn(), picks: createMemoryGuestPicks(), settings: createMemorySettings(), youtube: () => createFakeYouTube([]), createPlayer: () => createFakePlayer(), photos: createFakePhotos().photos, curator: () => createFakeCurator().curator, aiDefaults: { gemini: 'model-1', claude: 'model-2', openai: 'model-3' }, loadStarter: async () => '{}' }}>
        <Studio />
      </StudioPortsProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not open your library/);
    click('Try again');
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('finding songs', () => {
  it('searches by title or singer', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    type('Search songs', 'queen');
    expect(titles()).toEqual(['Charlie']);
    type('Search songs', 'beatles');
    expect(titles()).toEqual(['Alpha', 'Bravo']);
  });

  it('can show only the broken songs', async () => {
    const lib = library();
    lib.songs[1] = { ...lib.songs[1]!, status: 'broken' };
    setup({ library: lib });
    await screen.findByRole('heading', { name: 'Alpha' });
    type('Show', 'broken');
    expect(titles()).toEqual(['Bravo']);
  });

  it('points out songs that look like the same song twice', async () => {
    const lib = library();
    lib.songs.push(song(D, 'Alpha (Karaoke Version)', 'Beatles'));
    setup({ library: lib });
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(screen.getByText(/1 possible duplicate/)).toBeInTheDocument();
  });
});

describe('editing one song', () => {
  it('changes it, and the library then has unpublished changes', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Alpha');
    type('Title', 'Alpha Remastered');
    click('Remove genre Pop');
    pick('Add a genre', 'Rock');
    pick('Add a genre', '__new__');
    type('New genre', 'disco');
    click('Add genre');
    pick('Voice', 'duet');
    click('Save');
    expect(await screen.findByRole('heading', { name: 'Alpha Remastered' })).toBeInTheDocument();
    expect(screen.getByText(/The Beatles · English · Rock, Disco/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Alpha Remastered' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Edit song' })).not.toBeInTheDocument();
    expect(status()).toMatch(/unpublished changes/);
  });

  it('says why a change was refused and keeps the form open', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Alpha');
    type('Title', '   ');
    click('Save');
    expect(screen.getByRole('alert')).toHaveTextContent(/title/i);
    expect(screen.getByRole('form', { name: 'Edit song' })).toBeInTheDocument();
    expect(status()).toMatch(/Everything is published/);
  });

  it('picks the decade from a list, and keeps one the song already has', async () => {
    const lib = library();
    lib.songs[0] = { ...lib.songs[0]!, decade: '1930s' };
    setup({ library: lib });
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Alpha');
    expect(screen.getByLabelText('Decade')).toHaveValue('1930s');
    pick('Decade', '1980s');
    click('Save');
    click('Edit Alpha');
    expect(screen.getByLabelText('Decade')).toHaveValue('1980s');
  });

  it('offers every country, language and genre the library already uses as drop-downs', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Charlie');
    const options = (label: string) => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value);
    expect(options('Country')).toContain('United Kingdom');
    expect(options('Country')).toContain('Taiwan');
    expect(options('Language')).toEqual(expect.arrayContaining(['English', 'Tagalog']));
    expect(options('Add a genre')).toContain('Rock'); // used by Bravo
    expect(options('Add a genre')).not.toContain('Pop'); // already on Charlie
    expect(chips()).toEqual(['Pop']);
  });

  it('closes the form on Cancel without changing anything', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Alpha');
    type('Title', 'Nope');
    click('Cancel');
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(status()).toMatch(/Everything is published/);
  });
});

describe('editing many songs', () => {
  it('adds a genre to everything selected', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(rowOf('Alpha'));
    fireEvent.click(rowOf('Charlie'));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    type('Genre to add', 'Disco');
    click('Add genre');
    click('Edit Alpha');
    expect(chips()).toEqual(['Pop', 'Disco']);
    click('Cancel');
    click('Edit Bravo');
    expect(chips()).toEqual(['Rock']); // not selected, not touched
  });

  it('marks songs broken and live again', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(rowOf('Bravo'));
    click('Mark broken');
    type('Show', 'broken');
    expect(titles()).toEqual(['Bravo']);
    expect(rowOf('Bravo')).toBeChecked(); // the selection stays, so the next action applies to it
    click('Mark live');
    expect(titles()).toEqual([]); // no broken songs left
  });

  it('asks before deleting, then takes the songs out of the library and every list', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(rowOf('Alpha'));
    click('Delete…');
    expect(titles()).toHaveLength(3); // nothing happens until it is confirmed
    click('Keep them');
    expect(screen.queryByRole('button', { name: 'Delete 1 song' })).not.toBeInTheDocument();
    click('Delete…');
    click('Delete 1 song');
    expect(titles()).toEqual(['Bravo', 'Charlie']);
    goTo('Lists');
    expect(within(screen.getByRole('region', { name: 'Favorites' })).queryByText('Alpha')).not.toBeInTheDocument();
  });

  it('puts the selection into a list', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(rowOf('Bravo'));
    type('List to add to', 'l1');
    click('Add to list');
    goTo('Lists');
    expect(within(screen.getByRole('region', { name: 'Favorites' })).getByText('Bravo')).toBeInTheDocument();
  });

  it('files two names of a singer under one name', async () => {
    const start = library();
    start.songs[1] = song(B, 'Bravo', 'Fab Four', { genres: ['Rock'] });
    setup({ library: start });
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(screen.getByText('Merge singers'));
    fireEvent.click(screen.getByLabelText('Singer The Beatles'));
    fireEvent.click(screen.getByLabelText('Singer Fab Four'));
    type('Merged name', 'The Beatles');
    click('Merge');
    click('Edit Bravo');
    expect(screen.getByLabelText('Singer')).toHaveValue('The Beatles');
  });
});

describe('lists', () => {
  it('makes a list and refuses a name already used', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Lists');
    type('New list name', 'Duets');
    click('Create list');
    expect(screen.getByRole('region', { name: 'Duets' })).toBeInTheDocument();
    type('New list name', 'duets');
    click('Create list');
    expect(screen.getByRole('alert')).toHaveTextContent(/already/i);
  });

  it('adds songs to a list by searching, then reorders and removes them', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Lists');
    const list = () => within(screen.getByRole('region', { name: 'Favorites' }));
    type('Find songs to add to Favorites', 'brav');
    click('Add Bravo');
    expect(list().getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Alpha'),
      expect.stringContaining('Charlie'),
      expect.stringContaining('Bravo'),
    ]);
    fireEvent.click(list().getByRole('button', { name: 'Move Bravo up' }));
    fireEvent.click(list().getByRole('button', { name: 'Remove Alpha from list' }));
    expect(list().getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Bravo'),
      expect.stringContaining('Charlie'),
    ]);
  });

  it('renames a list, and deletes it after asking', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Lists');
    type('Name of Favorites', 'Best');
    click('Rename');
    expect(screen.getByRole('region', { name: 'Best' })).toBeInTheDocument();
    click('Delete list');
    expect(screen.getByRole('region', { name: 'Best' })).toBeInTheDocument();
    click('Yes, delete Best');
    expect(screen.queryByRole('region', { name: 'Best' })).not.toBeInTheDocument();
  });
});

describe('publishing', () => {
  it('publishes the changes as the next version, and says guests can refresh', async () => {
    const { writer } = setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Alpha');
    type('Title', 'Alpha Remastered');
    click('Save');
    click('Publish');
    await flush();
    expect(writer.publishes).toHaveLength(1);
    expect(writer.publishes[0]!.baseVersion).toBe(1);
    expect(writer.publishes[0]!.library.songs[0]!.title).toBe('Alpha Remastered');
    expect(status()).toMatch(/Published as version 2/);
    expect(status()).toMatch(/Refresh songs/);
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled(); // nothing left to publish
  });

  it('has nothing to publish or discard until something changes', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeDisabled();
  });

  it('can throw away the changes', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(rowOf('Alpha'));
    click('Delete…');
    click('Delete 1 song');
    expect(titles()).toHaveLength(2);
    click('Discard changes');
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(status()).toMatch(/Everything is published/);
  });

  it('keeps the edits and says so when someone else published first', async () => {
    const { writer } = setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    writer.publishedElsewhere(library());
    fireEvent.click(rowOf('Alpha'));
    click('Delete…');
    click('Delete 1 song');
    click('Publish');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/changed somewhere else/);
    expect(titles()).toHaveLength(2); // the edit is still here
    expect(writer.stored().songs).toHaveLength(3); // and nothing was overwritten
  });

  it('tells a Google account that is not on the host list why it cannot publish', async () => {
    const { writer } = setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    writer.failWith(Object.assign(new Error('denied'), { code: 'permission-denied' }));
    fireEvent.click(rowOf('Alpha'));
    click('Delete…');
    click('Delete 1 song');
    click('Publish');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/not on the list of hosts/i);
  });

  it('says so, and keeps the changes, when publishing fails for another reason', async () => {
    const { writer } = setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    writer.failWith(new Error('offline'));
    fireEvent.click(rowOf('Alpha'));
    click('Delete…');
    click('Delete 1 song');
    click('Publish');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/Could not publish/);
    expect(status()).toMatch(/unpublished changes/);
  });
});

describe('import and export', () => {
  it('downloads the library as JSON and as a spreadsheet', async () => {
    const { download } = setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    click('Download JSON');
    click('Download CSV');
    expect(download).toHaveBeenNthCalledWith(1, 'guestlight-library.json', libraryToJson(library()), 'application/json');
    expect(download).toHaveBeenNthCalledWith(2, 'guestlight-songs.csv', songsToCsv(linked(library()).songs), 'text/csv');
  });

  it('shows what a JSON file holds before anything is added, and adds only the new songs', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    const file = libraryToJson({ songs: [song(A, 'Alpha', 'The Beatles'), song(D, 'Delta', 'ABBA')], lists: [] });
    await chooseFile('Import JSON file', 'lib.json', file);
    expect(screen.getByTestId('import-preview')).toHaveTextContent('1 new song');
    expect(screen.getByTestId('import-preview')).toHaveTextContent('1 already in your library');
    click('Add to library');
    goTo('Songs');
    expect(titles()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
  });

  it('lists the rows it could not use', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    const file = JSON.stringify({ songs: [song(D, 'Delta', 'ABBA'), { id: 'bad' }], lists: [] });
    await chooseFile('Import JSON file', 'lib.json', file);
    expect(screen.getByTestId('import-preview')).toHaveTextContent('song 2');
  });

  it('warns that songs past the 30-day limit will stay hidden from guests', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    const old = song(D, 'Delta', 'ABBA', { refreshedAt: NOW - 40 * 86_400_000 });
    await chooseFile('Import JSON file', 'lib.json', libraryToJson({ songs: [old], lists: [] }));
    expect(screen.getByTestId('import-preview')).toHaveTextContent(/30 days/);
  });

  it('can replace the library with the file, after asking', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    await chooseFile('Import JSON file', 'lib.json', libraryToJson({ songs: [song(D, 'Delta', 'ABBA')], lists: [] }));
    click('Replace library…');
    click('Yes, replace everything');
    goTo('Songs');
    expect(titles()).toEqual(['Delta']);
  });

  it('refuses a file that is not a library', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    fireEvent.change(screen.getByLabelText('Import JSON file'), { target: { files: [new File(['hello'], 'x.json')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/not a GuestLight library/i);
  });

  it('applies tag changes from a spreadsheet', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    await chooseFile('Import CSV file', 'songs.csv', `id,title,genres\n${A},Alpha Two,Disco\nzzzzzzzzzzz,Ghost,Pop\n`);
    expect(screen.getByTestId('import-preview')).toHaveTextContent('1 song will change');
    expect(screen.getByTestId('import-preview')).toHaveTextContent('line 3');
    click('Apply spreadsheet changes');
    goTo('Songs');
    expect(titles()).toContain('Alpha Two');
  });

  it('offers the starter songs while the library is empty, and only then', async () => {
    setup({ library: { songs: [], lists: [] } });
    await flush();
    goTo('Import / Export');
    click('Add the starter songs');
    await waitFor(() => expect(screen.getByTestId('import-preview')).toHaveTextContent('1 new song'));
    click('Add to library');
    goTo('Songs');
    expect(titles()).toEqual(['Starter Song']);
    goTo('Import / Export');
    expect(screen.queryByRole('button', { name: 'Add the starter songs' })).not.toBeInTheDocument();
  });
});

// ---- YouTube tools (Phase 5b-2) -------------------------------------------------------

const KEY = 'secret-test-key';
const video = (id: string, over: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
  id, title: 'Queen - Somebody To Love (Karaoke Version)', channel: 'Sing King', durationSec: 295,
  embeddable: true, ageRestricted: false, isPublic: true, isLive: false, ...over,
});
const V1 = 'Q1w2E3r4T5y';
const V2 = 'Z9x8C7v6B5n';
const V3 = 'M1n2B3v4C5x';
const linkTo = (id: string) => `https://youtu.be/${id}`;
const lookUp = async (id: string) => {
  type('YouTube link', linkTo(id));
  click('Look up');
  await flush();
};

describe('the YouTube key', () => {
  it('asks for a key on the Add songs tab when none is saved', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Add songs');
    expect(await screen.findByText(/add your YouTube API key on the Settings tab/i)).toBeInTheDocument();
  });

  it('checks a typed key with YouTube, keeps it in this browser, and never shows it again', async () => {
    const { settings, keysUsed, youtube } = setup({ videos: [video('dQw4w9WgXcQ')] });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Settings');
    expect(await screen.findByTestId('key-status')).toHaveTextContent('No key is saved');
    type('Paste your key', KEY);
    click('Save key');
    await waitFor(() => expect(screen.getByTestId('key-status')).toHaveTextContent('A key is saved in this browser.'));
    expect(keysUsed).toContain(KEY);
    expect(youtube.asked.videos).toHaveLength(1);
    expect(settings.values.get('youtubeKey')).toBe(KEY);
    expect(document.body.textContent).not.toContain(KEY);
    expect((screen.getByLabelText('Replace the key') as HTMLInputElement).value).toBe('');
  });

  it('does not keep a key that YouTube refuses, and says why', async () => {
    const { settings, youtube } = setup();
    youtube.failWith(new YouTubeError('bad-key', 'YouTube does not accept this key. Check that it was copied whole.'));
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Settings');
    await screen.findByTestId('key-status');
    type('Paste your key', 'wrong');
    click('Save key');
    expect(await screen.findByRole('alert')).toHaveTextContent(/does not accept this key/);
    expect(settings.values.has('youtubeKey')).toBe(false);
  });

  it('keeps a key when only today\'s allowance is used up, because the key itself is real', async () => {
    const { settings, youtube } = setup();
    youtube.failWith(new YouTubeError('quota', 'used up'));
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Settings');
    await screen.findByTestId('key-status');
    type('Paste your key', KEY);
    click('Save key');
    await waitFor(() => expect(settings.values.get('youtubeKey')).toBe(KEY));
  });

  it('removes the key from this browser', async () => {
    const { settings } = setup({ key: KEY });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Settings');
    expect(await screen.findByTestId('key-status')).toHaveTextContent('A key is saved');
    click('Remove key');
    await waitFor(() => expect(screen.getByTestId('key-status')).toHaveTextContent('No key is saved'));
    expect(settings.values.has('youtubeKey')).toBe(false);
  });

  it('shows how many searches were used today', async () => {
    setup({ key: KEY, settings: { youtubeKey: KEY, searchUsage: JSON.stringify({ day: Math.floor((NOW - 8 * 3_600_000) / 86_400_000), used: 7 }) } });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Settings');
    expect(await screen.findByTestId('search-count')).toHaveTextContent('7 of 100 used');
  });
});

describe('adding a song by link', () => {
  const open = async (options: Parameters<typeof setup>[0] = {}) => {
    const made = setup({ key: KEY, ...options });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Add songs');
    await screen.findByLabelText('YouTube link');
    return made;
  };

  it('looks the video up, fills in a first guess, and adds it to the draft', async () => {
    const { writer } = await open({ videos: [video(V1)] });
    await lookUp(V1);
    expect(await screen.findByRole('heading', { name: 'Queen - Somebody To Love (Karaoke Version)' })).toBeInTheDocument();
    expect(screen.getByText(/Sing King · 4:55/)).toBeInTheDocument();

    click(/^Add Queen - Somebody/);
    expect(screen.getByLabelText('Title')).toHaveValue('Somebody To Love');
    expect(screen.getByLabelText('Singer')).toHaveValue('Queen'); // Queen is already in the library, so it is selected
    expect(screen.getByLabelText('Language')).toHaveValue('English');
    expect(screen.getByLabelText('Country')).toHaveValue('United Kingdom'); // brought along from Queen's other song
    pick('Add a genre', 'Rock');
    pick('Add a genre', '__new__');
    type('New genre', 'classic');
    click('Add genre');
    click('Add to library');

    expect(screen.getByTestId('add-status')).toHaveTextContent('Added “Somebody To Love”');
    expect(status()).toBe('You have unpublished changes.');
    goTo('Songs');
    expect(titles()).toContain('Somebody To Love');
    click('Publish');
    await waitFor(() => expect(writer.publishes).toHaveLength(1));
    const added = writer.stored().songs.find((s) => s.id === V1)!;
    expect(added).toMatchObject({ title: 'Somebody To Love', artist: 'Queen', language: 'English', genres: ['Rock', 'classic'], country: 'United Kingdom', vocal: 'group', addedBy: 'host', status: 'live', durationSec: 295, channel: 'Sing King', refreshedAt: NOW });
  });

  it('has the same fields as editing a song', async () => {
    await open({ videos: [video(V1)] });
    await lookUp(V1);
    click(/^Add Queen - Somebody/);
    const form = within(screen.getByRole('form', { name: /^Add Queen/ }));
    for (const label of ['Title', 'Singer', 'Language', 'Country', 'Decade', 'Voice', 'Add a genre']) {
      expect(form.getByLabelText(label)).toBeInTheDocument();
    }
    expect(form.getByRole('group', { name: 'Genres' })).toBeInTheDocument();
  });

  it('lets any singer already in the library be picked, and a new one be typed', async () => {
    const { writer } = await open({ videos: [video(V1, { title: 'Somebody To Love Karaoke' })] });
    await lookUp(V1);
    click(/^Add Somebody/);
    expect(screen.getByLabelText('Singer')).toHaveValue(''); // the title names no singer
    const singers = [...(screen.getByLabelText('Singer') as HTMLSelectElement).options].map((o) => o.value);
    expect(singers).toEqual(expect.arrayContaining(['Queen', 'The Beatles']));
    expect(singers.filter((s) => s === 'Beatles')).toHaveLength(0); // one entry per singer, not per spelling

    pick('Singer', '__new__');
    type('New singer name', 'Abba');
    pick('Language', '__new__');
    type('New language', 'Swedish');
    pick('Decade', '1970s');
    pick('Voice', 'group');
    click('Add to library');
    click('Publish');
    await waitFor(() => expect(writer.publishes).toHaveLength(1));
    expect(writer.stored().songs.find((s) => s.id === V1)).toMatchObject({ artist: 'Abba', language: 'Swedish', decade: '1970s', vocal: 'group' });
  });

  it('brings a picked singer\'s country along', async () => {
    await open({ videos: [video(V1, { title: 'Somebody To Love Karaoke' })] });
    await lookUp(V1);
    click(/^Add Somebody/);
    expect(screen.getByLabelText('Country')).toHaveValue('');
    expect(screen.getByLabelText('Voice')).toHaveValue('');
    pick('Singer', 'Queen');
    expect(screen.getByLabelText('Country')).toHaveValue('United Kingdom');
    expect(screen.getByLabelText('Voice')).toHaveValue('group'); // Queen's other song is a group song
  });

  it('keeps a country or voice the host already chose when a singer is picked', async () => {
    await open({ videos: [video(V1, { title: 'Somebody To Love Karaoke' })] });
    await lookUp(V1);
    click(/^Add Somebody/);
    pick('Voice', 'duet');
    pick('Singer', 'Queen');
    expect(screen.getByLabelText('Voice')).toHaveValue('duet');
  });

  it('fills in the voice for a singer already in the library when the video names them', async () => {
    await open({ videos: [video(V1)] });
    await lookUp(V1);
    click(/^Add Queen - Somebody/);
    expect(screen.getByLabelText('Voice')).toHaveValue('group');
  });

  it('will not add a song with no singer chosen', async () => {
    await open({ videos: [video(V1, { title: 'Somebody To Love Karaoke' })] });
    await lookUp(V1);
    click(/^Add Somebody/);
    click('Add to library');
    expect(screen.getByRole('alert')).toHaveTextContent(/singer/i);
  });

  it('explains a link that is not a video, without asking YouTube', async () => {
    const { youtube } = await open();
    type('YouTube link', 'https://www.youtube.com/playlist?list=PL12345');
    click('Look up');
    expect(await screen.findByRole('alert')).toHaveTextContent(/not a single video/);
    type('YouTube link', 'https://example.com/watch?v=Q1w2E3r4T5y');
    click('Look up');
    expect(await screen.findByRole('alert')).toHaveTextContent(/not from YouTube/);
    expect(youtube.asked.videos).toHaveLength(0);
  });

  it('says so when YouTube has no such video', async () => {
    await open({ videos: [] });
    await lookUp(V1);
    expect(await screen.findByRole('alert')).toHaveTextContent(/no video with that link/);
  });

  it.each([
    ['cannot be embedded', { embeddable: false }, /does not allow this video to play outside YouTube/],
    ['is age-restricted', { ageRestricted: true }, /age-restricted/],
    ['is too long', { durationSec: 4_000 }, /too long/],
    ['is a live stream', { isLive: true }, /live stream/],
  ])('refuses a video that %s, and cannot be added', async (_why, over, message) => {
    await open({ videos: [video(V1, over)] });
    await lookUp(V1);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: /^Add Queen/ })).toBeDisabled();
  });

  it('warns when the title does not say karaoke', async () => {
    await open({ videos: [video(V1, { title: 'Queen - Somebody To Love (Official Video)' })] });
    await lookUp(V1);
    expect(await screen.findByText(/may not be a karaoke version/)).toBeInTheDocument();
  });

  it('does not warn about a karaoke version', async () => {
    await open({ videos: [video(V1)] });
    await lookUp(V1);
    await screen.findByRole('heading', { name: /Somebody To Love/ });
    expect(screen.queryByText(/may not be a karaoke version/)).not.toBeInTheDocument();
  });

  it('shows a video that is already in the library and will not add it again', async () => {
    await open({ videos: [video(A, { title: 'The Beatles - Alpha (Karaoke)' })] });
    await lookUp(A);
    expect(await screen.findByText(/Already in your library as Alpha by The Beatles/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Add The Beatles/ })).toBeDisabled();
  });

  it('spots the same song under another video', async () => {
    await open({ videos: [video(V1, { title: 'Queen - Charlie (Karaoke Version)' })] });
    await lookUp(V1);
    expect(await screen.findByText(/Already in your library as Charlie by Queen/)).toBeInTheDocument();
  });

  it('plays a preview in the one preview player, reusing it for the next video', async () => {
    const { player } = await open({ videos: [video(V1), video(V2, { title: 'Abba - Waterloo (Karaoke)' })] });
    expect(document.querySelector('.preview')).not.toBeVisible();
    await lookUp(V1);
    click(/^Preview Queen/);
    await flush();
    expect(player.loads.map((l) => l.videoId)).toEqual([V1]);
    expect(screen.getByRole('region', { name: 'Preview' })).toBeVisible();
    await lookUp(V2);
    click(/^Preview Abba/);
    await flush();
    expect(player.loads.map((l) => l.videoId)).toEqual([V1, V2]);
    click('Close preview');
    expect(player.state).toBe('paused');
    expect(document.querySelector('.preview')).not.toBeVisible();
  });

  it('shows what YouTube said when the lookup fails', async () => {
    const { youtube } = await open({ videos: [video(V1)] });
    youtube.failWith(new YouTubeError('quota', 'YouTube says today\'s allowance for this key is used up.'));
    await lookUp(V1);
    expect(await screen.findByRole('alert')).toHaveTextContent(/allowance for this key is used up/);
  });

  it('does not put the key anywhere on the page', async () => {
    await open({ videos: [video(V1)] });
    await lookUp(V1);
    await screen.findByRole('heading', { name: /Somebody To Love/ });
    expect(document.body.innerHTML).not.toContain(KEY);
  });
});

describe('searching YouTube', () => {
  const open = async (options: Parameters<typeof setup>[0] = {}) => {
    const made = setup({ key: KEY, ...options });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Add songs');
    await screen.findByLabelText('Search YouTube');
    return made;
  };
  const search = async (text: string) => {
    type('Search YouTube', text);
    click('Search');
    await flush();
  };

  it('lists the results with their length and channel, and counts the search', async () => {
    const { youtube, settings } = await open({ videos: [video(V1), video(V2, { title: 'Abba - Waterloo (Karaoke)', channel: 'KaraFun' })] });
    expect(screen.getByTestId('searches-left')).toHaveTextContent('100 of 100 searches left today.');
    await search('queen karaoke');
    expect(youtube.asked.searches).toEqual(['queen karaoke']);
    expect(await screen.findByRole('heading', { name: 'Abba - Waterloo (Karaoke)' })).toBeInTheDocument();
    expect(screen.getByTestId('searches-left')).toHaveTextContent('99 of 100 searches left today.');
    expect(JSON.parse(settings.values.get('searchUsage')!)).toMatchObject({ used: 1 });
  });

  it('leaves out results that cannot be used and says how many', async () => {
    await open({ videos: [video(V1), video(V2, { embeddable: false }), video(V3, { durationSec: 5_000 })] });
    await search('queen');
    expect(await screen.findAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(screen.getByText(/2 results were left out/)).toBeInTheDocument();
  });

  it('says so when nothing usable comes back', async () => {
    await open({ videos: [video(V1, { embeddable: false })] });
    await search('queen');
    expect(await screen.findByText('No usable videos found.')).toBeInTheDocument();
  });

  it('stops searching when the day\'s searches are used, but links still work', async () => {
    const day = Math.floor((NOW - 8 * 3_600_000) / 86_400_000);
    await open({ videos: [video(V1)], settings: { youtubeKey: KEY, searchUsage: JSON.stringify({ day, used: 100 }) } });
    type('Search YouTube', 'queen');
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
    expect(screen.getByTestId('searches-left')).toHaveTextContent('No searches left today');
    await lookUp(V1);
    expect(await screen.findByRole('heading', { name: /Somebody To Love/ })).toBeInTheDocument();
  });

  it('does not count a search that failed', async () => {
    const { youtube } = await open({ videos: [video(V1)] });
    youtube.failWith(new YouTubeError('network', 'Could not reach YouTube. Check your connection.'));
    await search('queen');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not reach YouTube/);
    expect(screen.getByTestId('searches-left')).toHaveTextContent('100 of 100');
  });

  it('adds a song from a search result', async () => {
    await open({ videos: [video(V1)] });
    await search('queen');
    click(/^Add Queen/);
    click('Add to library');
    expect(screen.getByTestId('add-status')).toHaveTextContent('Added');
  });
});

describe('broken songs', () => {
  const withBroken = () => {
    const lib = library();
    lib.songs[1] = { ...lib.songs[1]!, status: 'broken' };
    lib.lists[0]!.songIds = [A, B, C];
    return lib;
  };

  it('lists them in their own section, and leaves the section out when nothing is broken', async () => {
    setup({ library: withBroken() });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Reports');
    expect(screen.getByRole('heading', { name: 'Broken songs (1)' })).toBeInTheDocument();
    cleanup();
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Reports');
    expect(screen.queryByRole('heading', { name: /Broken songs/ })).not.toBeInTheDocument();
  });

  it('removes a broken song after one more tap', async () => {
    setup({ library: withBroken() });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Reports');
    const section = screen.getByRole('region', { name: 'Broken songs' });
    fireEvent.click(within(section).getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(section).getByRole('button', { name: 'Yes, remove' }));
    expect(screen.queryByRole('heading', { name: /Broken songs/ })).not.toBeInTheDocument();
    goTo('Songs');
    expect(titles()).toEqual(['Alpha', 'Charlie']);
  });

  it('replaces a broken song with a working video, keeping its tags and its place in the lists', async () => {
    const { youtube, writer } = setup({
      library: withBroken(),
      key: KEY,
      videos: [video(V1, { title: 'Beatles - Bravo (Karaoke Version)', channel: 'New Channel', durationSec: 180 })],
    });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Reports');
    fireEvent.click(screen.getByRole('button', { name: 'Replace Bravo' }));
    expect((await screen.findByLabelText('Search YouTube') as HTMLInputElement).value).toBe('The Beatles Bravo karaoke');
    click('Search');
    await flush();
    expect(youtube.asked.searches).toEqual(['The Beatles Bravo karaoke']);
    click(/^Use this video for Beatles - Bravo/);
    expect(screen.queryByRole('heading', { name: /Broken songs/ })).not.toBeInTheDocument();

    click('Publish');
    await waitFor(() => expect(writer.publishes).toHaveLength(1));
    const stored = writer.stored();
    expect(stored.songs.map((s) => s.id)).toEqual([A, V1, C]);
    expect(stored.songs[1]).toMatchObject({ title: 'Bravo', artist: 'The Beatles', genres: ['Rock'], status: 'live', channel: 'New Channel', durationSec: 180, refreshedAt: NOW });
    expect(stored.lists[0]!.songIds).toEqual([A, V1, C]);
  });

  it('will not use a video that is already another song', async () => {
    setup({ library: withBroken(), key: KEY, videos: [video(A, { title: 'The Beatles - Alpha (Karaoke)' })] });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Reports');
    fireEvent.click(screen.getByRole('button', { name: 'Replace Bravo' }));
    await screen.findByLabelText('YouTube link');
    await lookUp(A);
    expect(await screen.findByText(/Already in your library as Alpha/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Use this video for/ })).toBeDisabled();
  });

  it('asks for a key before it can look for a replacement', async () => {
    setup({ library: withBroken() });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Reports');
    fireEvent.click(screen.getByRole('button', { name: 'Replace Bravo' }));
    expect(await screen.findByText(/add your YouTube API key on the Settings tab/i)).toBeInTheDocument();
  });
});

describe('refreshing YouTube data', () => {
  const DAY = 86_400_000;
  const old = () => {
    const lib = library();
    lib.songs = lib.songs.map((s) => ({ ...s, refreshedAt: NOW - 26 * DAY }));
    return lib;
  };
  // Bravo's video is gone.
  const videos = [video(A, { channel: 'New Channel' }), video(C)];
  const open = async (options: Parameters<typeof setup>[0]) => {
    const made = setup(options);
    await screen.findByRole('heading', { name: 'Alpha' });
    return made;
  };

  it('asks for a refresh when songs are more than 25 days old, and not before', async () => {
    await open({ library: old(), key: KEY });
    expect(screen.getByRole('region', { name: 'Refresh' })).toHaveTextContent('3 songs need refreshing');
    cleanup();
    await open({ key: KEY });
    expect(screen.queryByRole('region', { name: 'Refresh' })).not.toBeInTheDocument();
  });

  it('checks every song, marks the gone ones broken, and saves on Publish', async () => {
    const { writer } = await open({ library: old(), key: KEY, videos });
    click('Refresh now');
    expect(await screen.findByText(/Checked 3 songs\. 1 song no longer plays/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refresh now' })).not.toBeInTheDocument();
    click('Publish');
    await waitFor(() => expect(writer.publishes).toHaveLength(1));
    expect(writer.stored().songs.map((s) => [s.status, s.refreshedAt])).toEqual([['live', NOW], ['broken', NOW], ['live', NOW]]);
    goTo('Reports');
    expect(screen.getByRole('heading', { name: 'Broken songs (1)' })).toBeInTheDocument();
  });

  it('can be run from Reports at any time', async () => {
    const { youtube } = await open({ key: KEY, videos });
    goTo('Reports');
    expect(screen.getByText('Oldest check: today.')).toBeInTheDocument();
    click('Check videos now');
    expect(await screen.findByText(/Checked 3 songs/)).toBeInTheDocument();
    expect(youtube.asked.videos).toEqual([[A, B, C]]);
  });

  it('says to add a key, and changes nothing when YouTube fails', async () => {
    await open({ library: old() });
    expect(await screen.findByText(/Add your YouTube API key on the Settings tab to refresh them/)).toBeInTheDocument();
    cleanup();
    const { youtube } = await open({ library: old(), key: KEY });
    youtube.failWith(new YouTubeError('network', 'Could not reach YouTube.'));
    click('Refresh now');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach YouTube.');
    expect(status()).toMatch(/Everything is published/);
  });

  it('deletes guest picks older than 30 days', async () => {
    const pickAt = (id: string, sungAt: number): GuestPick => ({ id, title: id, channel: 'c', sungAt, times: 1 });
    const { picks } = await open({ picks: [pickAt(A, NOW - 31 * DAY), pickAt(B, NOW - 29 * DAY)] });
    await waitFor(() => expect(picks.stored('host').map((p) => p.id)).toEqual([B]));
  });
});

describe('Google Drive backup', () => {
  const open = async (options: Parameters<typeof setup>[0] = {}) => {
    const drive = options.backup ?? createFakeBackup();
    const made = setup({ ...options, backup: drive });
    await screen.findByRole('heading', { name: 'Alpha' });
    return { ...made, drive };
  };
  const connect = async () => {
    goTo('Import / Export');
    click('Connect Drive');
    await screen.findByRole('button', { name: 'Back up now' });
  };
  const addList = () => {
    goTo('Lists');
    type('New list name', 'Duets');
    click('Create list');
  };

  it('is not offered when the app has no Google client id', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Import / Export');
    expect(screen.queryByRole('button', { name: 'Connect Drive' })).not.toBeInTheDocument();
  });

  it('backs up each publish once connected, keeping ten copies', async () => {
    const drive = createFakeBackup(Array.from({ length: 10 }, (_, i) => ({ name: `old ${i}`, text: '{}' })));
    await open({ backup: drive });
    await connect();
    addList();
    click('Publish');
    await waitFor(() => expect(drive.files.at(-1)!.name).toBe('guestlight-2026-12-22-000000.json'));
    await waitFor(() => expect(drive.files).toHaveLength(10));
    expect(drive.files[0]!.name).toBe('old 1');
    expect(drive.files.at(-1)!.text).toContain('Duets');
  });

  it('still publishes when the backup fails, and says so', async () => {
    const { drive, writer } = await open();
    await connect();
    drive.refuse('Your Google Drive is full.');
    addList();
    click('Publish');
    expect(await screen.findByText(/Drive backup: Your Google Drive is full/)).toBeInTheDocument();
    expect(writer.publishes).toHaveLength(1);
    expect(drive.files).toHaveLength(0);
  });

  it('restores a copy as changes to check, and asks for a refresh', async () => {
    const copy = libraryToJson({ songs: [song(D, 'Restored', 'ABBA', { durationSec: 0, channel: '', refreshedAt: 0 })], lists: [] });
    const { writer } = await open({ backup: createFakeBackup([{ name: 'copy', text: copy }]) });
    await connect();
    click('Restore…');
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    click('Yes, replace everything');
    expect(await screen.findByText(/Restored\. Press Refresh now/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Refresh' })).toHaveTextContent('1 song needs refreshing');
    expect(status()).toMatch(/unpublished changes/);
    expect(writer.publishes).toHaveLength(0);
    goTo('Songs');
    expect(titles()).toEqual(['Restored']);
  });
});

describe('adding from the preview', () => {
  const panel = () => within(screen.getByRole('region', { name: 'Preview' }));

  it('offers Add beside the video, opens the form and brings it into view', async () => {
    // Some browsers return a promise from this, which must not reach React as an effect's cleanup.
    const scrolled = vi.fn(() => Promise.resolve());
    Element.prototype.scrollIntoView = scrolled;
    setup({ key: 'k', videos: [video('aaaaaaaaaaz', { title: 'Abba - Waterloo (Karaoke)' })] });
    await screen.findByRole('tab', { name: 'Songs' });
    goTo('Add songs');
    await screen.findByLabelText('Search YouTube');
    type('Search YouTube', 'waterloo');
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Preview Abba - Waterloo (Karaoke)' }));
    fireEvent.click(panel().getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('form', { name: 'Add Abba - Waterloo (Karaoke)' })).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalled();
    click('Cancel'); // closing the form runs the effect's cleanup
    expect(screen.getByRole('tab', { name: 'Songs' })).toBeInTheDocument();
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});

describe('filling in the Add form with AI', () => {
  const waterloo = video('aaaaaaaaaaz', { title: 'abba waterloo ktv' });
  const described = {
    title: 'Waterloo', artist: 'abba', language: 'english', genres: ['pop'], decade: '1970s', vocal: 'group' as const,
    country: 'Sweden', artistAliases: ['アバ'],
  };
  const openForm = async (settings: Record<string, string>, ai = createFakeCurator({ described })) => {
    const made = setup({ settings, ai, videos: [waterloo] });
    await screen.findByRole('tab', { name: 'Songs' });
    goTo('Add songs');
    await screen.findByLabelText('Search YouTube');
    type('Search YouTube', 'waterloo');
    click('Search');
    fireEvent.click(await screen.findByRole('button', { name: 'Add abba waterloo ktv' }));
    return made;
  };
  const keys = { youtubeKey: 'k', geminiKey: 'g' };

  it('fills the details for the host to check, and adds them only on Add to library', async () => {
    const { writer } = await openForm(keys);
    fireEvent.click(await screen.findByRole('button', { name: 'Fill in with AI' }));
    expect(await screen.findByTestId('ai-filled')).toHaveTextContent('アバ');
    expect(screen.getByLabelText('Title')).toHaveValue('Waterloo');
    click('Add to library');
    click('Publish');
    await screen.findByText(/Published as version/);
    const added = (await writer.read('host')).songs.find((s) => s.id === waterloo.id);
    expect(added).toMatchObject({
      title: 'Waterloo', artist: 'abba', language: 'English', genres: ['Pop'], decade: '1970s', vocal: 'group',
      country: 'Sweden', addedBy: 'host',
    });
    expect((await writer.read('host')).artists!.find((a) => a.name === 'abba')!.aliases).toEqual(['アバ']);
  });

  it('fills a duet as two singers', async () => {
    const ai = createFakeCurator({ described: { ...described, artist: 'abba', otherArtists: ['Cher'], vocal: 'duet' } });
    const { writer } = await openForm(keys, ai);
    fireEvent.click(await screen.findByRole('button', { name: 'Fill in with AI' }));
    await screen.findByTestId('ai-filled');
    expect(screen.getByLabelText('New singer 2 name')).toHaveValue('Cher');
    click('Add to library');
    click('Publish');
    await screen.findByText(/Published as version/);
    const added = (await writer.read('host')).songs.find((s) => s.id === waterloo.id);
    expect(added).toMatchObject({ artist: 'abba & Cher', artistIds: ['abba', 'cher'] });
  });

  it('says when it cannot tell, or when the AI fails, and leaves the form alone', async () => {
    const ai = createFakeCurator();
    await openForm(keys, ai);
    fireEvent.click(await screen.findByRole('button', { name: 'Fill in with AI' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not tell');
    ai.failWith(new CuratorError('quota', 'Gemini’s limit is used up.'));
    click('Fill in with AI');
    expect(await screen.findByText('Gemini’s limit is used up.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to library' })).toBeEnabled();
  });

  it('says where to add a key when there is none', async () => {
    await openForm({ youtubeKey: 'k' });
    expect(await screen.findByText(/add an AI key on the Settings tab/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fill in with AI' })).not.toBeInTheDocument();
  });
});

describe('guest picks', () => {
  const P1 = 'Q1w2E3r4T5y';
  const P2 = 'Z9x8C7v6B5n';
  const pick1: GuestPick = { id: P1, title: 'Queen - Somebody To Love (Lyrics)', channel: 'Queen Fan', durationSec: 295, sungAt: NOW - 1_000, times: 2 };
  const pick2: GuestPick = { id: P2, title: 'Abba - Waterloo', channel: 'AbbaVEVO', sungAt: NOW - 5_000, times: 1 };
  const open = async (options: Parameters<typeof setup>[0] = {}) => {
    const made = setup({ picks: [pick1, pick2], ...options });
    await screen.findByRole('heading', { name: 'Alpha' });
    goTo('Guest picks');
    await screen.findByRole('heading', { name: pick1.title }); // the inbox has loaded
    return made;
  };

  it('lists what guests brought, latest first, with the channel, length and how often it was sung', async () => {
    await open();
    const items = await screen.findAllByRole('heading', { level: 3 });
    expect(items.map((h) => h.textContent)).toEqual(['Queen - Somebody To Love (Lyrics)', 'Abba - Waterloo']);
    expect(screen.getByText(/Queen Fan · 4:55 · sung 2 times/)).toBeInTheDocument();
    expect(screen.getByText(/AbbaVEVO · sung once/)).toBeInTheDocument(); // no length was known
  });

  it('says so when there are none, and does not read the inbox until the tab is opened', async () => {
    const { picks } = setup({ picks: [] });
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(picks.recorded).toEqual([]);
    const listed = vi.spyOn(picks, 'list');
    expect(listed).not.toHaveBeenCalled();
    goTo('Guest picks');
    expect(await screen.findByTestId('no-picks')).toBeInTheDocument();
    expect(listed).toHaveBeenCalledTimes(1);
  });

  it('says what went wrong, and offers another try, when the inbox cannot be read', async () => {
    const { picks } = setup({ picks: [pick1] });
    await screen.findByRole('heading', { name: 'Alpha' });
    picks.failWith(new Error('offline'));
    goTo('Guest picks');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not open the guest picks/);
    picks.failWith(null);
    click('Try again');
    expect(await screen.findByRole('heading', { name: /Somebody To Love/ })).toBeInTheDocument();
  });

  it('keeps a pick: checks it with YouTube, opens the usual Add form, and adds it to the draft', async () => {
    const { youtube, writer } = await open({ key: KEY, videos: [video(P1, { title: 'Queen - Somebody To Love (Lyrics)' })] });
    click('Keep Queen - Somebody To Love (Lyrics)');
    await flush();
    expect(youtube.asked.videos).toEqual([[P1]]);
    expect(screen.getByLabelText('Title')).toHaveValue('Somebody To Love');
    expect(screen.getByLabelText('Singer')).toHaveValue('Queen');
    click('Add to library');
    expect(screen.getByRole('status')).toHaveTextContent('Added “Somebody To Love”');
    click('Publish');
    await waitFor(() => expect(writer.publishes).toHaveLength(1));
    expect(writer.stored().songs.find((s) => s.id === P1)).toMatchObject({ title: 'Somebody To Love', artist: 'Queen', durationSec: 295, addedBy: 'host', status: 'live' });
  });

  it('asks for a YouTube key before it can keep a song', async () => {
    const { youtube } = await open({ videos: [video(P1)] });
    click('Keep Queen - Somebody To Love (Lyrics)');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/add your YouTube API key on the Settings tab/);
    expect(youtube.asked.videos).toEqual([]);
  });

  it('will not keep a video YouTube now refuses, and says why', async () => {
    await open({ key: KEY, videos: [video(P1, { embeddable: false })] });
    click('Keep Queen - Somebody To Love (Lyrics)');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/does not allow this video to play outside YouTube/);
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('says so when YouTube no longer has the video', async () => {
    await open({ key: KEY, videos: [] });
    click('Keep Queen - Somebody To Love (Lyrics)');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/no longer has that video/);
  });

  it('does not offer to keep a song that is already in the library', async () => {
    const lib = library();
    lib.songs.push(song(P1, 'Somebody To Love', 'Queen'));
    await open({ key: KEY, library: lib });
    expect(screen.getByText('Already in your library.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep Queen - Somebody To Love (Lyrics)' })).toBeDisabled();
  });

  it('dismisses a pick after a second tap, and only that one', async () => {
    const { picks } = await open();
    await screen.findAllByRole('heading', { level: 3 });
    const row = screen.getByRole('heading', { name: 'Abba - Waterloo' }).closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Dismiss' }));
    expect(picks.stored('host')).toHaveLength(2); // not yet
    fireEvent.click(within(row).getByRole('button', { name: 'Yes, dismiss' }));
    await flush();
    expect(picks.stored('host').map((p) => p.id)).toEqual([P1]);
    expect(screen.queryByRole('heading', { name: 'Abba - Waterloo' })).not.toBeInTheDocument();
  });

  it('previews a pick in the shared preview player', async () => {
    const { player } = await open();
    click('Preview Abba - Waterloo');
    await flush();
    expect(player.loads.map((l) => l.videoId)).toEqual([P2]);
  });
});

describe('the Add songs menu', () => {
  const tabs = (name: string) => within(screen.getByRole('tablist', { name })).getAllByRole('tab').map((t) => t.textContent);

  it('holds the three ways of adding, and reopens the one used last', async () => {
    setup();
    await screen.findByRole('tab', { name: 'Songs' });
    expect(tabs('Studio')).toEqual(['Songs', 'Add songs', 'Lists', 'Reports', 'Import / Export', 'Settings']);
    expect(screen.queryByRole('tablist', { name: 'Add songs' })).not.toBeInTheDocument();
    goTo('Add songs');
    expect(tabs('Add songs')).toEqual(['Search or link', 'AI curator', 'Guest picks']);
    expect(screen.getByRole('tab', { name: 'Search or link' })).toHaveAttribute('aria-selected', 'true');
    goTo('Guest picks');
    goTo('Songs');
    goTo('Add songs');
    expect(screen.getByRole('tab', { name: 'Add songs' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Guest picks' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('a library stored the old way', () => {
  const update = () => screen.queryByRole('button', { name: 'Update library format' });

  it('says so, and publishes it the new way with one button', async () => {
    const { writer } = setup({ library: { ...library(), outdated: true } as LibraryData });
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Update library format');
    await flush();
    expect(writer.publishes).toHaveLength(1);
    expect(writer.publishes[0]!.baseVersion).toBe(1);
    expect(writer.publishes[0]!.library.songs).toHaveLength(3);
    expect(writer.publishes[0]!.library.artists!.map((a) => a.name)).toEqual(['The Beatles', 'Queen']);
    expect(update()).not.toBeInTheDocument();
  });

  it('shows nothing for a library already in the new format', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(update()).not.toBeInTheDocument();
  });

  it('keeps the button when the update fails', async () => {
    const { writer } = setup({ library: { ...library(), outdated: true } as LibraryData });
    await screen.findByRole('heading', { name: 'Alpha' });
    writer.failWith(new Error('offline'));
    click('Update library format');
    await flush();
    expect(screen.getByRole('alert')).toHaveTextContent(/Could not publish/);
    expect(update()).toBeInTheDocument();
  });
});

describe('singers', () => {
  const open = async () => {
    const made = setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(screen.getByText('Edit singer'));
    return made;
  };
  const publish = async (writer: ReturnType<typeof setup>['writer']) => {
    click('Publish');
    await flush();
    return writer.publishes[0]!.library;
  };

  it('edits a singer once for all their songs', async () => {
    const { writer } = await open();
    type('Singer to edit', 'beatles');
    type('Singer name', 'Fab Four');
    type('Other names', 'Beatles\n披頭四');
    type('Singer\'s country', 'United Kingdom');
    click('Save singer');
    const library = await publish(writer);
    expect(library.artists![0]).toMatchObject({ name: 'Fab Four', aliases: ['Beatles', '披頭四', 'The Beatles'], country: 'United Kingdom' });
    expect(library.songs.map((s) => s.artist)).toEqual(['Fab Four', 'Fab Four', 'Queen']);
  });

  it('says when another singer already has the name', async () => {
    await open();
    type('Singer to edit', 'beatles');
    type('Singer name', 'queen');
    click('Save singer');
    expect(screen.getByRole('alert')).toHaveTextContent(/Another singer has that name/);
  });

  it('gives a song a second singer', async () => {
    const { writer } = await open();
    click('Edit Charlie');
    click('Add another singer');
    type('Singer 2', 'The Beatles');
    click('Save');
    const library = await publish(writer);
    expect(library.songs[2]).toMatchObject({ artist: 'Queen & The Beatles', artistIds: ['queen', 'beatles'] });
    expect(library.songs).toHaveLength(3);
  });
});
