import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFakePlayer } from '../../adapters/fake-player';
import { normalizeArtist } from '../../core/library';
import type { LibraryData } from '../../core/libraryEdit';
import type { Song } from '../../core/model';
import type { PhotoPage } from '../../core/singerPhoto';
import { createFakeAuth } from '../../test/fakeAuth';
import { createFakeCurator } from '../../test/fakeCurator';
import { createFakePhotos } from '../../test/fakePhotos';
import { createFakeYouTube, createMemorySettings } from '../../test/fakeYouTube';
import { createMemoryLibraryWriter } from '../../test/memoryLibrary';
import { createMemoryGuestPicks } from '../../test/memoryPicks';
import { resetStores } from '../hooks/stores';
import Studio from './Studio';
import { StudioPortsProvider, type StudioPorts } from './studioPorts';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, vi.fn()], offlineReady: [false, vi.fn()], updateServiceWorker: vi.fn() }),
}));

const song = (id: string, artist: string, extra: Partial<Song> = {}): Song => ({
  id, title: id, artist, artistKey: normalizeArtist(artist), language: 'English', genres: [], durationSec: 200,
  channel: 'c', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: 1, ...extra,
});
const page = (title: string, description = 'singer'): PhotoPage => ({
  title, description, pageUrl: `https://en.wikipedia.org/wiki/${title}`, imageUrl: `https://img/${encodeURIComponent(title)}.jpg`, disambiguation: false,
});
const library = (): LibraryData => ({
  songs: [song('a', 'Adele'), song('b', 'Adele'), song('c', 'Bono'), song('d', 'Cher', { artistImage: 'https://img/cher.jpg' })],
  lists: [],
});
const PAGES = { Adele: [page('Adele'), page('Adele (singer)', 'English singer')] };

function setup(settings = createMemorySettings(), pages: Record<string, PhotoPage[]> = PAGES) {
  resetStores();
  const writer = createMemoryLibraryWriter(library());
  const fake = createFakePhotos(pages);
  const ports: StudioPorts = {
    auth: createFakeAuth({ uid: 'host', isHost: true }),
    writer,
    newId: () => 'x',
    now: () => 1,
    download: vi.fn(),
    picks: createMemoryGuestPicks(),
    settings,
    youtube: () => createFakeYouTube([]),
    curator: () => createFakeCurator().curator,
    aiDefaults: { gemini: 'm1', claude: 'm2', openai: 'm3' },
    backup: null,
    photos: fake.photos,
    createPlayer: () => createFakePlayer(),
    loadStarter: async () => '{}',
  };
  render(
    <StudioPortsProvider ports={ports}>
      <Studio />
    </StudioPortsProvider>,
  );
  return { writer, fake, settings };
}

afterEach(cleanup);

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const open = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: 'Reports' }));
  await screen.findByRole('heading', { name: 'Singer photos' });
};
const find = async () => {
  await open();
  fireEvent.click(await screen.findByRole('button', { name: 'Find photos for 2 singers' }));
  await screen.findByRole('group', { name: 'Photo of Bono' });
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
};
const card = (name: string) => within(screen.getByRole('group', { name: `Photo of ${name}` }));
const published = async (writer: ReturnType<typeof createMemoryLibraryWriter>) => {
  click('Publish');
  await screen.findByText(/Published as version/);
  return (await writer.read('host')).songs.map((s) => s.artistImage);
};

describe('singer photos', () => {
  it('looks up only when asked, and saves only what the host confirms', async () => {
    const { writer, fake } = setup();
    await open();
    expect(fake.asked).toEqual([]);
    click('Find photos for 2 singers');
    const adele = within(await screen.findByRole('group', { name: 'Photo of Adele' }));
    expect(adele.getByRole('img')).toHaveAttribute('src', 'https://img/Adele.jpg');
    expect(adele.getByRole('link', { name: 'Adele' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Adele');
    expect(screen.getByTestId('publish-status')).toHaveTextContent('Everything is published');
    fireEvent.click(adele.getByRole('button', { name: 'Not this one' }));
    fireEvent.click(adele.getByRole('button', { name: 'Use this photo' }));
    const img = 'https://img/Adele%20(singer).jpg';
    expect(await published(writer)).toEqual([img, img, undefined, 'https://img/cher.jpg']);
  });

  it('takes a pasted https address when there is no good match', async () => {
    const { writer } = setup();
    await find();
    const bono = card('Bono');
    expect(bono.getByText(/No photo found/)).toBeInTheDocument();
    fireEvent.change(bono.getByLabelText('Image address'), { target: { value: 'http://x/y.jpg' } });
    fireEvent.click(bono.getByRole('button', { name: 'Use this address' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('https://');
    fireEvent.change(bono.getByLabelText('Image address'), { target: { value: 'https://x/y.jpg' } });
    fireEvent.click(bono.getByRole('button', { name: 'Use this address' }));
    expect((await published(writer))[2]).toBe('https://x/y.jpg');
  });

  it('confirms every photo on screen in one tap', async () => {
    const { writer } = setup(createMemorySettings(), { ...PAGES, Bono: [page('Bono')] });
    await find();
    click('Use all 2 photos shown');
    expect(await published(writer)).toEqual(['https://img/Adele.jpg', 'https://img/Adele.jpg', 'https://img/Bono.jpg', 'https://img/cher.jpg']);
  });

  it('does not ask again about a skipped singer, but lets the host pick them', async () => {
    const settings = createMemorySettings();
    setup(settings);
    await find();
    fireEvent.click(card('Bono').getByRole('button', { name: 'Skip' }));
    expect(screen.queryByRole('group', { name: 'Photo of Bono' })).not.toBeInTheDocument();
    cleanup();
    const { fake } = setup(settings);
    await open();
    expect(await screen.findByRole('button', { name: 'Find photos for 1 singer' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Add or change one singer’s photo'), { target: { value: 'bono' } });
    expect(await screen.findByRole('group', { name: 'Photo of Bono' })).toBeInTheDocument();
    expect(fake.asked.map((a) => a.query)).toEqual(['Bono']);
  });

  it('changes a photo already there', async () => {
    const { writer } = setup(createMemorySettings(), { Cher: [page('Cher')] });
    await open();
    fireEvent.change(await screen.findByLabelText('Add or change one singer’s photo'), { target: { value: 'cher' } });
    fireEvent.click(within(await screen.findByRole('group', { name: 'Photo of Cher' })).getByRole('button', { name: 'Use this photo' }));
    expect((await published(writer))[3]).toBe('https://img/Cher.jpg');
  });

  it('says when Wikipedia cannot be reached, and can try again', async () => {
    const { fake } = setup();
    fake.fail();
    await open();
    click('Find photos for 2 singers');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach Wikipedia');
    fake.fail(false);
    click('Find photos for 2 singers');
    expect(await screen.findByRole('group', { name: 'Photo of Adele' })).toBeInTheDocument();
  });
});
