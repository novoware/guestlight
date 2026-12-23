import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { normalizeArtist } from '../../core/library';
import type { LibraryData } from '../../core/libraryEdit';
import { libraryToJson, songsToCsv } from '../../core/libraryTransfer';
import type { Song } from '../../core/model';
import { createFakeAuth } from '../../test/fakeAuth';
import { createMemoryLibraryWriter } from '../../test/memoryLibrary';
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

function setup(options: { user?: { uid: string; isHost: boolean } | null; library?: LibraryData; starter?: string } = {}) {
  resetStores();
  const auth = createFakeAuth(options.user === undefined ? { uid: 'host', isHost: true } : options.user);
  const writer = createMemoryLibraryWriter(options.library ?? library());
  let n = 0;
  const download = vi.fn();
  const ports: StudioPorts = {
    auth,
    writer,
    newId: () => `new${++n}`,
    now: () => NOW,
    download,
    loadStarter: async () => options.starter ?? libraryToJson({ songs: [song(D, 'Starter Song', 'Starter Singer')], lists: [] }),
  };
  render(
    <StudioPortsProvider ports={ports}>
      <Studio />
    </StudioPortsProvider>,
  );
  return { auth, writer, download };
}

afterEach(cleanup);

const titles = () => screen.queryAllByRole('listitem').map((li) => within(li).queryByRole('heading')?.textContent ?? '').filter(Boolean);
const rowOf = (title: string) => screen.getByRole('checkbox', { name: `Select ${title}` });
const status = () => screen.getByTestId('publish-status').textContent;
const goTo = (tab: string) => fireEvent.click(screen.getByRole('tab', { name: tab }));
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
      <StudioPortsProvider ports={{ auth, writer, newId: () => 'x', now: () => NOW, download: vi.fn(), loadStarter: async () => '{}' }}>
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
    type('Genres', 'Rock, Disco');
    type('Voice', 'duet');
    click('Save');
    expect(await screen.findByRole('heading', { name: 'Alpha Remastered' })).toBeInTheDocument();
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

  it('does not accept a decade that is not like 1980s', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    click('Edit Alpha');
    type('Decade', 'eighties');
    click('Save');
    expect(screen.getByRole('alert')).toHaveTextContent(/1980s/);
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
    expect(screen.getByLabelText('Genres')).toHaveValue('Pop, Disco');
    click('Cancel');
    click('Edit Bravo');
    expect(screen.getByLabelText('Genres')).toHaveValue('Rock'); // not selected, not touched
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

  it('files two spellings of a singer under one name', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Alpha' });
    fireEvent.click(screen.getByText('Merge singers'));
    fireEvent.click(screen.getByLabelText('Singer The Beatles'));
    fireEvent.click(screen.getByLabelText('Singer Beatles'));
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
    expect(download).toHaveBeenNthCalledWith(2, 'guestlight-songs.csv', songsToCsv(library().songs), 'text/csv');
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
