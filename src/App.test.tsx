import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [false, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: vi.fn(),
  }),
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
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
