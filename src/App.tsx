import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { PortsProvider, type Ports } from './ui/ports';

// One lazy chunk per screen, so Stage and Remote never download Studio code.
const Stage = lazy(() => import('./ui/stage/Stage'));
const Remote = lazy(() => import('./ui/remote/Remote'));
const Studio = lazy(() => import('./ui/studio/Studio'));

function Home() {
  return (
    <main className="screen">
      <h1>GuestLight</h1>
      <p>Party karaoke powered by YouTube.</p>
      <nav>
        <Link to="/stage">Stage</Link> · <Link to="/studio">Studio</Link>
      </nav>
    </main>
  );
}

function NotFound() {
  return (
    <main className="screen">
      <h1>Page not found</h1>
      <Link to="/">Back to start</Link>
    </main>
  );
}

// Loads the real ports (Firebase and the rest) when a screen that needs them opens.
// Tests pass their own ports instead.
function WithPorts({ ports, children }: { ports?: Ports; children: ReactNode }) {
  const [loaded, setLoaded] = useState<Ports | null>(ports ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (loaded) return;
    let cancelled = false;
    void import('./composition')
      .then((m) => {
        if (!cancelled) setLoaded(m.getPorts());
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not start the app');
      });
    return () => {
      cancelled = true;
    };
  }, [loaded]);
  if (error) return <main className="screen"><p role="alert">{error}</p></main>;
  if (!loaded) return <main className="screen">Loading…</main>;
  return <PortsProvider ports={loaded}>{children}</PortsProvider>;
}

export function App({ ports }: { ports?: Ports } = {}) {
  return (
    <Suspense fallback={<main className="screen">Loading…</main>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/stage" element={<WithPorts ports={ports}><Stage /></WithPorts>} />
        <Route path="/r/:code" element={<Remote />} />
        <Route path="/studio" element={<Studio />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
