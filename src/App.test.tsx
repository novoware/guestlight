import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { createFakePlayer } from './adapters/fake-player';
import { createStaticLibrary } from './adapters/static-library';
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
    createPlayer: () => createFakePlayer(),
  };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App ports={ports} />
    </MemoryRouter>,
  );
}

describe('routes', () => {
  it('renders Stage at /stage', async () => {
    renderAt('/stage');
    expect(await screen.findByTestId('stage')).toBeInTheDocument();
  });

  it('renders Remote with the room code at /r/:code', async () => {
    renderAt('/r/ABCD');
    expect(await screen.findByTestId('remote')).toHaveTextContent('ABCD');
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
