import { useEffect, useState } from 'react';
import { Wordmark } from '../Brand';
import { connectAuth, useAuthStore } from '../hooks/stores';
import { UpdatePrompt } from '../hooks/UpdatePrompt';
import { AddPanel } from './AddPanel';
import { CuratorPanel } from './CuratorPanel';
import { GeminiSettings } from './GeminiSettings';
import { GuestPicksPanel } from './GuestPicksPanel';
import { ListsPanel } from './ListsPanel';
import { PreviewProvider } from './Preview';
import { ReportsPanel } from './ReportsPanel';
import { SettingsPanel } from './SettingsPanel';
import { SongsPanel } from './SongsPanel';
import { TransferPanel } from './TransferPanel';
import { useStudioPorts } from './studioPorts';
import { useWorkshop } from './useWorkshop';

type Section = 'songs' | 'add' | 'curator' | 'reports' | 'picks' | 'lists' | 'transfer' | 'settings';
const SECTIONS: { id: Section; label: string }[] = [
  { id: 'songs', label: 'Songs' },
  { id: 'add', label: 'Add songs' },
  { id: 'curator', label: 'Curator' },
  { id: 'reports', label: 'Reports' },
  { id: 'picks', label: 'Guest picks' },
  { id: 'lists', label: 'Lists' },
  { id: 'transfer', label: 'Import / Export' },
  { id: 'settings', label: 'Settings' },
];

export default function Studio() {
  const { auth } = useStudioPorts();
  const user = useAuthStore((s) => s.user);
  const ready = useAuthStore((s) => s.ready);
  const [signInError, setSignInError] = useState<string | null>(null);

  useEffect(() => connectAuth(auth), [auth]);

  if (!ready) {
    return <main className="screen" data-testid="studio">Loading…</main>;
  }
  if (!user?.isHost) {
    return (
      <main className="screen" data-testid="studio">
        <Wordmark height={64} />
        <h1>Studio</h1>
        <p>Sign in with Google to build your song library.</p>
        <button
          className="big-button"
          onClick={() => {
            setSignInError(null);
            auth.signInHost().catch((e: unknown) => setSignInError(e instanceof Error ? e.message : 'Sign-in failed'));
          }}
        >
          Sign in with Google
        </button>
        {signInError && <p role="alert">{signInError}</p>}
        <UpdatePrompt />
      </main>
    );
  }
  return <Workshop uid={user.uid} signOut={() => void auth.signOut()} />;
}

function Workshop({ uid, signOut }: { uid: string; signOut: () => void }) {
  const workshop = useWorkshop(uid);
  const [section, setSection] = useState<Section>('songs');
  const [ask, setAsk] = useState(''); // a request the Reports tab hands to the curator
  const { status, base, draft, changed, publishing, notice } = workshop;

  // Closing the tab with unpublished changes loses them, so the browser asks first.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  if (status === 'loading') return <main className="screen" data-testid="studio">Opening your library…</main>;
  if (status === 'error' || !base || !draft) {
    return (
      <main className="screen" data-testid="studio">
        <Wordmark height={64} />
        <p role="alert">Could not open your library. Check your connection and try again.</p>
        <button onClick={workshop.reload}>Try again</button>
      </main>
    );
  }

  const publishedText =
    notice?.kind === 'ok' && !changed
      ? notice.text
      : changed
        ? 'You have unpublished changes.'
        : base.version === 0
          ? 'Nothing is published yet.'
          : `Everything is published (version ${base.version}).`;

  return (
    <main className="studio" data-testid="studio">
      <header className="studio-header">
        <Wordmark height={40} />
        <h1>Studio</h1>
        <button onClick={signOut}>Sign out</button>
      </header>

      <div className="publish-bar" role="region" aria-label="Publish">
        <p data-testid="publish-status">{publishedText}</p>
        <div className="row">
          <button className="primary" disabled={!changed || publishing} onClick={() => void workshop.publish()}>
            {publishing ? 'Publishing…' : 'Publish'}
          </button>
          <button disabled={!changed || publishing} onClick={workshop.discard}>Discard changes</button>
        </div>
        {notice?.kind === 'error' && (
          <div>
            <p role="alert">{notice.text}</p>
            {notice.reload && <button onClick={workshop.reload}>Reload library</button>}
          </div>
        )}
      </div>

      <div role="tablist" className="studio-tabs">
        {SECTIONS.map((s) => (
          <button key={s.id} role="tab" aria-selected={section === s.id} onClick={() => { setAsk(''); setSection(s.id); }}>{s.label}</button>
        ))}
      </div>

      <PreviewProvider>
      <div role="tabpanel">
        {section === 'songs' && <SongsPanel library={draft} apply={workshop.apply} />}
        {section === 'add' && <AddPanel library={draft} apply={workshop.apply} />}
        {section === 'curator' && <CuratorPanel uid={uid} library={draft} apply={workshop.apply} initialPrompt={ask} />}
        {section === 'reports' && (
          <ReportsPanel library={draft} apply={workshop.apply} onAsk={(text) => { setAsk(text); setSection('curator'); }} />
        )}
        {section === 'picks' && <GuestPicksPanel uid={uid} library={draft} apply={workshop.apply} />}
        {section === 'lists' && <ListsPanel library={draft} apply={workshop.apply} />}
        {section === 'transfer' && <TransferPanel library={draft} setLibrary={workshop.setDraft} />}
        {section === 'settings' && (
          <>
            <SettingsPanel />
            <section className="settings">
              <GeminiSettings />
            </section>
          </>
        )}
      </div>
      </PreviewProvider>
      <UpdatePrompt />
    </main>
  );
}
