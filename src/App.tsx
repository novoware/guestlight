import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router-dom';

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

export function App() {
  return (
    <Suspense fallback={<main className="screen">Loading…</main>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/stage" element={<Stage />} />
        <Route path="/r/:code" element={<Remote />} />
        <Route path="/studio" element={<Studio />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
