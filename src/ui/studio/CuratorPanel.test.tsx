import { createFakePhotos } from '../../test/fakePhotos';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFakePlayer } from '../../adapters/fake-player';
import { normalizeArtist } from '../../core/library';
import type { LibraryData } from '../../core/libraryEdit';
import type { Song } from '../../core/model';
import type { YouTubeVideo } from '../../core/youtubeVideo';
import { CuratorError } from '../../ports/Curator';
import { createFakeAuth } from '../../test/fakeAuth';
import { createFakeCurator } from '../../test/fakeCurator';
import { createFakeYouTube, createMemorySettings } from '../../test/fakeYouTube';
import { createMemoryLibraryWriter } from '../../test/memoryLibrary';
import { createMemoryGuestPicks } from '../../test/memoryPicks';
import { resetStores } from '../hooks/stores';
import Studio from './Studio';
import { StudioPortsProvider, type StudioPorts } from './studioPorts';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, vi.fn()], offlineReady: [false, vi.fn()], updateServiceWorker: vi.fn() }),
}));

const NOW = Date.UTC(2026, 11, 25);
const video = (id: string, title: string, over: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
  id, title, channel: 'Sing King', durationSec: 240, embeddable: true, ageRestricted: false, isPublic: true, isLive: false, ...over,
});
const TEN = video('aaaaaaaaaaa', '陳奕迅 - 十年 KTV');
const KING = video('bbbbbbbbbbb', '陳奕迅 - 浮誇 KTV');
const eason = { name: '陳奕迅', aliases: ['Eason Chan'], language: 'Cantonese' };
const suggestion = (title: string, extra = {}) => ({ title, artist: '陳奕迅', language: 'Cantonese', genres: ['Pop'], ...extra });
const old: Song = {
  id: 'ooooooooooo', title: 'Old Song', artist: 'Eason Chan', artistKey: normalizeArtist('Eason Chan'), language: 'Cantonese',
  genres: [], durationSec: 200, channel: 'c', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: NOW,
};

function setup(
  options: {
    answers?: Parameters<typeof createFakeCurator>[0];
    videos?: YouTubeVideo[];
    settings?: Record<string, string>;
    library?: LibraryData;
  } = {},
) {
  resetStores();
  const writer = createMemoryLibraryWriter(options.library ?? { songs: [], lists: [] });
  const youtube = createFakeYouTube(options.videos ?? [TEN, KING]);
  const fake = createFakeCurator(options.answers);
  const settings = createMemorySettings(options.settings ?? { youtubeKey: 'yk', geminiKey: 'gk' });
  let n = 0;
  const ports: StudioPorts = {
    auth: createFakeAuth({ uid: 'host', isHost: true }),
    writer,
    newId: () => `k${++n}`,
    now: () => NOW,
    download: vi.fn(),
    picks: createMemoryGuestPicks(),
    settings,
    youtube: () => youtube,
    backup: null,
    photos: createFakePhotos().photos, curator: (provider, key, model) => {
      fake.asked.keys.push(`${provider}/${key}/${model}`);
      return fake.curator;
    },
    aiDefaults: { gemini: 'model-1', claude: 'model-2', openai: 'model-3' },
    createPlayer: () => createFakePlayer(),
    loadStarter: async () => '{}',
  };
  const view = render(
    <StudioPortsProvider ports={ports}>
      <Studio />
    </StudioPortsProvider>,
  );
  return { writer, youtube, fake, settings, view };
}

afterEach(cleanup);

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const open = async (tab = 'AI curator') => {
  if (tab === 'AI curator') fireEvent.click(await screen.findByRole('tab', { name: 'Add songs' }));
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const ask = async (text = 'Eason Chan hits') => {
  await screen.findByLabelText('What songs do you want?');
  type('What songs do you want?', text);
  click('Suggest songs');
};
const publish = async (writer: ReturnType<typeof createMemoryLibraryWriter>) => {
  click('Publish');
  await screen.findByText(/Published as version/);
  return (await writer.read('host')).songs;
};

describe('the curator tab', () => {
  it('asks for both keys before it can be used', async () => {
    setup({ settings: { youtubeKey: 'yk' } });
    await open();
    expect(await screen.findByText(/add your YouTube API key and your Gemini API key/)).toBeInTheDocument();
  });

  it('suggests, finds videos in the song’s language, and adds what the host approves', async () => {
    const { writer, youtube, fake } = setup({ answers: { suggestions: [suggestion('十年', { titleAliases: ['Ten Years'] })] } });
    await open();
    await ask();
    expect(await screen.findByTestId('curator-note')).toHaveTextContent('1 song to look for.');
    expect(youtube.asked.searches).toEqual([]);
    click('Find videos for 1 song');
    await screen.findByRole('button', { name: 'Approve 十年' });
    expect(youtube.asked.searches).toEqual(['陳奕迅 十年 KTV']);
    expect(screen.getByTestId('searches-left')).toHaveTextContent('99 of 100');
    expect(fake.asked.keys).toContain('gemini/gk/model-1');
    click('Approve 十年');
    expect(await publish(writer)).toMatchObject([
      { id: TEN.id, title: '十年', artist: '陳奕迅', aliases: ['Ten Years'], addedBy: 'ai', refreshedAt: NOW },
    ]);
  });

  it('keeps the country the library already has for a singer', async () => {
    const { writer } = setup({
      library: { songs: [{ ...old, country: 'Hong Kong' }], lists: [] },
      answers: { suggestions: [suggestion('十年', { country: 'China', artistAliases: ['Eason Chan'] })] },
    });
    await open();
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Find videos for 1 song' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve 十年' }));
    expect((await publish(writer)).map((s) => s.country)).toEqual(['Hong Kong', 'Hong Kong']);
  });

  it('takes the AI’s choice of video', async () => {
    setup({ answers: { suggestions: [suggestion('十年')], picks: [null] } });
    await open();
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Find videos for 1 song' }));
    expect(await screen.findByText('No matching video found')).toBeInTheDocument();
  });

  it('keeps the inbox when the host leaves and comes back, without searching again', async () => {
    const { youtube } = setup({ answers: { suggestions: [suggestion('十年')] } });
    await open();
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Find videos for 1 song' }));
    await screen.findByRole('button', { name: 'Approve 十年' });
    await open('Songs');
    await open();
    expect(await screen.findByRole('button', { name: 'Approve 十年' })).toBeInTheDocument();
    expect(youtube.asked.searches).toHaveLength(1);
  });

  it('stops when today’s searches run out, keeping the rest', async () => {
    const used = JSON.stringify({ day: Math.floor((NOW - 8 * 3_600_000) / 86_400_000), used: 99 });
    setup({
      settings: { youtubeKey: 'yk', geminiKey: 'gk', searchUsage: used },
      answers: { suggestions: [suggestion('十年'), suggestion('浮誇')] },
    });
    await open();
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Find videos for 2 songs' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No searches left today');
    expect(screen.getByRole('button', { name: 'Find videos for 1 song' })).toBeDisabled();
  });

  it('finds a singer’s songs with one search, under the name the library already uses', async () => {
    const { writer, youtube } = setup({
      library: { songs: [old], lists: [] },
      answers: {
        singer: eason,
        identified: [
          { index: 0, suggestion: suggestion('十年') },
          { index: 1, suggestion: suggestion('浮誇') },
        ],
      },
    });
    await open();
    await screen.findByLabelText('Or songs by a singer');
    type('Or songs by a singer', 'eason chan');
    click('Look up singer');
    expect(await screen.findByTestId('singer-check')).toHaveTextContent('Search for 陳奕迅 (Eason Chan)?');
    expect(youtube.asked.searches).toEqual([]);
    click('Search');
    expect(await screen.findByTestId('curator-note')).toHaveTextContent('Found 2 songs by Eason Chan.');
    expect(youtube.asked.searches).toEqual(['陳奕迅 KTV']);
    click('Select all found');
    click('Approve selected (2)');
    const songs = await publish(writer);
    expect(songs.map((s) => s.artist)).toEqual(['Eason Chan', 'Eason Chan', 'Eason Chan']);
    expect((await writer.read('host')).artists!.map((a) => [a.name, a.aliases])).toEqual([['Eason Chan', ['陳奕迅']]]);
  });

  it('says what Gemini said when it refuses', async () => {
    const { fake } = setup();
    fake.failWith(new CuratorError('quota', 'Gemini’s free limit is used up for now.'));
    await open();
    await ask();
    expect(await screen.findByRole('alert')).toHaveTextContent('free limit');
  });
});

describe('the Gemini key', () => {
  it('is tried before it is kept, in this browser only', async () => {
    const { settings, fake } = setup({ settings: {} });
    await open('Settings');
    await screen.findByLabelText('Paste your Gemini key');
    fake.failWith(new CuratorError('bad-key', 'Gemini refused the key.'));
    type('Paste your Gemini key', 'bad');
    click('Save Gemini settings');
    expect(await screen.findByRole('alert')).toHaveTextContent('refused');
    expect(settings.values.has('geminiKey')).toBe(false);
    fake.failWith(null);
    type('Paste your Gemini key', 'good');
    click('Save Gemini settings');
    await waitFor(() => expect(settings.values.get('geminiKey')).toBe('good'));
    expect(settings.values.get('geminiModel')).toBe('model-1');
  });

  it('is kept when the model is only busy', async () => {
    const { settings, fake } = setup({ settings: {} });
    await open('Settings');
    await screen.findByLabelText('Paste your Gemini key');
    fake.failWith(new CuratorError('busy', 'Gemini’s model model-1 is busy right now.'));
    type('Paste your Gemini key', 'good');
    click('Save Gemini settings');
    expect(await screen.findByText(/Saved in this browser\. .*is busy/)).toBeInTheDocument();
    expect(settings.values.get('geminiKey')).toBe('good');
  });
});

describe('reports', () => {
  const make = (id: string, title: string, artist: string, extra: Partial<Song> = {}): Song => ({
    ...old, id, title, artist, artistKey: normalizeArtist(artist), ...extra,
  });

  it('points at a thin spot and hands the request to the curator', async () => {
    setup({ library: { songs: [old], lists: [] } });
    await open('Reports');
    expect(await screen.findByText('Only 1 Cantonese song')).toBeInTheDocument();
    click('Ask for 10 popular Cantonese songs');
    expect(await screen.findByLabelText('What songs do you want?')).toHaveValue('10 popular Cantonese songs');
  });

  it('merges one singer filed under two names, keeping both searchable', async () => {
    const { writer } = setup({
      library: { songs: [make('a', '十年', '陳奕迅', { aliases: ['Eason Chan'] }), make('b', '浮誇', 'Eason Chan')], lists: [] },
    });
    await open('Reports');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep 陳奕迅' }));
    const songs = await publish(writer);
    expect(songs.map((s) => s.artist)).toEqual(['陳奕迅', '陳奕迅']);
    expect((await writer.read('host')).artists).toEqual([expect.objectContaining({ name: '陳奕迅', aliases: ['Eason Chan'] })]);
  });

  it('removes a duplicate copy after one more tap', async () => {
    const { writer } = setup({ library: { songs: [make('a', 'Flash', 'Queen'), make('b', 'Flash', 'Queen', { channel: 'Other' })], lists: [] } });
    await open('Reports');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Remove this copy' }))[1]!);
    click('Yes, remove');
    expect((await publish(writer)).map((s) => s.id)).toEqual(['a']);
  });
});

describe('a broken song', () => {
  const broken: Song = { ...old, id: TEN.id, title: '十年', artist: '陳奕迅', artistKey: normalizeArtist('陳奕迅'), status: 'broken' };
  const other = video('ccccccccccc', '陳奕迅 - 十年 KTV 伴奏');

  it.each([['with a Gemini key', { youtubeKey: 'yk', geminiKey: 'gk' }], ['without one', { youtubeKey: 'yk' }]])(
    'gets a replacement suggested %s, and the host takes it',
    async (_name, settings) => {
      const { writer, youtube } = setup({ library: { songs: [broken], lists: [] }, videos: [TEN, other], settings });
      fireEvent.click(await screen.findByRole('tab', { name: 'Reports' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Find a replacement for 十年' }));
      expect(youtube.asked.searches).toEqual(['陳奕迅 十年 KTV']);
      fireEvent.click(await screen.findByRole('button', { name: 'Use suggestion for 十年' }));
      expect(await publish(writer)).toMatchObject([{ id: other.id, title: '十年', status: 'live' }]);
    },
  );
});

describe('choosing another AI', () => {
  it.each([['claude', 'Claude', 'model-2'], ['openai', 'ChatGPT', 'model-3']])('keeps a key for %s and curates with it', async (id, name, model) => {
    const { settings, fake } = setup({ answers: { suggestions: [suggestion('十年')] } });
    await open('Settings');
    fireEvent.change(await screen.findByLabelText('Which AI'), { target: { value: id } });
    await screen.findByLabelText(`Paste your ${name} key`);
    type(`Paste your ${name} key`, 'other-key');
    click(`Save ${name} settings`);
    await waitFor(() => expect(settings.values.get(`${id}Key`)).toBe('other-key'));
    expect(settings.values.get('geminiKey')).toBe('gk');
    await open();
    await ask();
    expect(await screen.findByTestId('curator-note')).toHaveTextContent('1 song to look for.');
    expect(fake.asked.keys.at(-1)).toBe(`${id}/other-key/${model}`);
  });
});

describe('reviewing from the preview', () => {
  const two = () => setup({ answers: { suggestions: [suggestion('十年'), suggestion('浮誇')], picks: [0, 0] } });
  const panel = () => within(screen.getByRole('region', { name: 'Preview' }));
  const now = () => screen.getByTestId('preview-now').textContent;
  const reviewing = async () => {
    await open();
    await ask();
    fireEvent.click(await screen.findByRole('button', { name: 'Find videos for 2 songs' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preview 十年' }));
  };

  it('highlights the song playing, and approves or rejects on to the next', async () => {
    const { writer, youtube } = two();
    youtube.setSearchResults([TEN.id, KING.id]);
    await reviewing();
    expect(now()).toContain('十年');
    expect(screen.getAllByTestId('inbox-item')[0]).toHaveClass('previewing');
    fireEvent.click(panel().getByRole('button', { name: 'Approve' }));
    expect(now()).toContain('浮誇');
    expect(screen.getAllByTestId('inbox-item')[1]).toHaveClass('previewing');
    fireEvent.click(panel().getByRole('button', { name: 'Reject' }));
    expect(panel().getByText('Rejected')).toBeInTheDocument();
    expect((await publish(writer)).map((s) => s.title)).toEqual(['十年']);
  });

  it('skips on with Next, and drops the review buttons when the panel is closed', async () => {
    two();
    await reviewing();
    fireEvent.click(panel().getByRole('button', { name: 'Next' }));
    expect(now()).toContain('浮誇');
    expect(panel().queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    click('Close preview');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});
