import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import { normalizeRoomCode } from './core/roomCode';
import { Wordmark } from './ui/Brand';
import { PortsProvider, type Ports } from './ui/ports';
import { StudioPortsProvider, type StudioPorts } from './ui/studio/studioPorts';

// One lazy chunk per screen, so Stage and Remote never download Studio code.
const Stage = lazy(() => import('./ui/stage/Stage'));
const Remote = lazy(() => import('./ui/remote/Remote'));
const Studio = lazy(() => import('./ui/studio/Studio'));
const Privacy = lazy(() => import('./ui/Privacy'));

function Home() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <main className="screen">
      <h1 className="brand-h1">
        <Wordmark height={88} />
      </h1>
      <p>Party karaoke powered by YouTube.</p>
      <form
        className="home-join"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = normalizeRoomCode(code);
          setBad(!clean);
          if (clean) navigate(`/r/${clean}`);
        }}
      >
        <input aria-label="Party code" placeholder="Party code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} />
        <button type="submit">Join</button>
      </form>
      {bad && <p role="alert">That code does not look right. It has 4 letters.</p>}
      <nav>
        <Link to="/stage">Stage</Link> · <Link to="/studio">Studio</Link> · <Link to="/privacy">Privacy</Link>
      </nav>
    </main>
  );
}

function NotFound() {
  return (
    <main className="screen">
      <Wordmark height={56} />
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

// The same for Studio, which has its own ports so its code is built only on /studio.
function WithStudioPorts({ ports, children }: { ports?: StudioPorts; children: ReactNode }) {
  const [loaded, setLoaded] = useState<StudioPorts | null>(ports ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (loaded) return;
    let cancelled = false;
    void import('./composition-studio')
      .then((m) => {
        if (!cancelled) setLoaded(m.getStudioPorts());
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not start Studio');
      });
    return () => {
      cancelled = true;
    };
  }, [loaded]);
  if (error) return <main className="screen"><p role="alert">{error}</p></main>;
  if (!loaded) return <main className="screen">Loading…</main>;
  return <StudioPortsProvider ports={loaded}>{children}</StudioPortsProvider>;
}

export function App({ ports, studioPorts }: { ports?: Ports; studioPorts?: StudioPorts } = {}) {
  return (
    <Suspense fallback={<main className="screen">Loading…</main>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/stage" element={<WithPorts ports={ports}><Stage /></WithPorts>} />
        <Route path="/r/:code" element={<WithPorts ports={ports}><Remote /></WithPorts>} />
        <Route path="/studio" element={<WithStudioPorts ports={studioPorts}><Studio /></WithStudioPorts>} />
        <Route path="/privacy" element={<Privacy contact={import.meta.env.VITE_PRIVACY_CONTACT as string | undefined} appCheck={!!import.meta.env.VITE_RECAPTCHA_SITE_KEY} />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
