import { createFakePhotos } from './test/fakePhotos';
import { createFakeCurator } from './test/fakeCurator';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { createFakePlayer } from './adapters/fake-player';
import { createStaticLibrary } from './adapters/static-library';
import { createFakeLinks } from './test/fakeLinks';
import { createMemoryGuestPicks } from './test/memoryPicks';
import { createFakeYouTube, createMemorySettings } from './test/fakeYouTube';
import { createMemoryLibraryWriter } from './test/memoryLibrary';
import { App } from './App';
import { createFakeAuth } from './test/fakeAuth';
import { createMemoryRoomSync } from './test/memoryRoom';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [false, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: vi.fn(),
  }),
}));

function renderAt(path: string) {
  const auth = createFakeAuth(null);
  const ports = {
    auth,
    sync: createMemoryRoomSync(auth),
    library: createStaticLibrary({ version: 1, songs: [], lists: [] }),
    links: createFakeLinks(),
    picks: createMemoryGuestPicks(),
    createPlayer: () => createFakePlayer(),
  };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App
        ports={ports}
        studioPorts={{ auth, writer: createMemoryLibraryWriter(), newId: () => 'x', now: Date.now, backup: null, download: () => {}, picks: createMemoryGuestPicks(), settings: createMemorySettings(), youtube: () => createFakeYouTube([]), photos: createFakePhotos().photos, curator: () => createFakeCurator().curator,
        aiDefaults: { gemini: 'model-1', claude: 'model-2', openai: 'model-3' },
        createPlayer: () => createFakePlayer(), loadStarter: async () => '{}' }}
      />
    </MemoryRouter>,
  );
}

describe('routes', () => {
  it('renders Stage at /stage', async () => {
    renderAt('/stage');
    expect(await screen.findByTestId('stage')).toBeInTheDocument();
  });

  it('renders Remote with the room code at /r/:code', async () => {
    renderAt('/r/BCDF');
    expect(await screen.findByText('Room BCDF')).toBeInTheDocument();
    expect(screen.getByTestId('remote')).toBeInTheDocument();
  });

  it('joins by typing a party code on the home page', async () => {
    renderAt('/');
    fireEvent.change(screen.getByLabelText('Party code'), { target: { value: 'bcdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByText('Room BCDF')).toBeInTheDocument();
  });

  it('rejects a code that cannot be a party code', () => {
    renderAt('/');
    fireEvent.change(screen.getByLabelText('Party code'), { target: { value: 'ab1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/does not look right/);
  });

  it('renders Studio at /studio', async () => {
    renderAt('/studio');
    expect(await screen.findByTestId('studio')).toBeInTheDocument();
  });

  it('shows not found for unknown paths', async () => {
    renderAt('/nope');
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
  });
});

describe('without ports', () => {
  it('says so, instead of showing a blank page, when the build has no Firebase configuration', async () => {
    vi.resetModules();
    vi.doMock('./composition', () => ({
      getPorts: () => {
        throw new Error('This build has no Firebase configuration (VITE_FIREBASE_* are not set).');
      },
    }));
    const { App: FreshApp } = await import('./App');
    render(
      <MemoryRouter initialEntries={['/stage']}>
        <FreshApp />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('no Firebase configuration');
    vi.doUnmock('./composition');
  });
});
