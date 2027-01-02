import { useEffect, useState } from 'react';
import { STALE_AFTER_DAYS } from '../../core/library';
import { dueForRefresh } from '../../core/refresh';
import { Wordmark } from '../Brand';
import { connectAuth, useAuthStore } from '../hooks/stores';
import { UpdatePrompt } from '../hooks/UpdatePrompt';
import { AddPanel } from './AddPanel';
import { AiSettings } from './AiSettings';
import { CuratorPanel } from './CuratorPanel';
import { GuestPicksPanel } from './GuestPicksPanel';
import {
  AddIcon, GuestsIcon, ListsIcon, ReportsIcon, SearchIcon, SettingsIcon, SongsIcon, SparkleIcon, TransferIcon,
} from './icons';
import { ListsPanel } from './ListsPanel';
import { PreviewProvider } from './Preview';
import { ReportsPanel } from './ReportsPanel';
import { SettingsPanel } from './SettingsPanel';
import { SongsPanel } from './SongsPanel';
import { TransferPanel } from './TransferPanel';
import { useBackup } from './useBackup';
import { useRefresh } from './useRefresh';
import { useStudioPorts } from './studioPorts';
import { useWorkshop } from './useWorkshop';

type AddWay = 'add' | 'curator' | 'picks';
type Section = 'songs' | AddWay | 'lists' | 'reports' | 'transfer' | 'settings';

// The ways of getting a song in, under the Add songs tab.
const ADD_WAYS: { id: AddWay; label: string; Icon: () => React.JSX.Element }[] = [
  { id: 'add', label: 'Search or link', Icon: SearchIcon },
  { id: 'curator', label: 'AI curator', Icon: SparkleIcon },
  { id: 'picks', label: 'Guest picks', Icon: GuestsIcon },
];
const SECTIONS: { id: Section; label: string; Icon: () => React.JSX.Element }[] = [
  { id: 'songs', label: 'Songs', Icon: SongsIcon },
  { id: 'add', label: 'Add songs', Icon: AddIcon },
  { id: 'lists', label: 'Lists', Icon: ListsIcon },
  { id: 'reports', label: 'Reports', Icon: ReportsIcon },
  { id: 'transfer', label: 'Import / Export', Icon: TransferIcon },
  { id: 'settings', label: 'Settings', Icon: SettingsIcon },
];
const isAddWay = (section: Section): section is AddWay => ADD_WAYS.some((w) => w.id === section);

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
        <p className="muted"><a href={`${import.meta.env.BASE_URL}privacy`} target="_blank" rel="noreferrer">Privacy</a></p>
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
  const [addWay, setAddWay] = useState<AddWay>('add'); // the way of adding used last
  const go = (next: Section) => {
    if (isAddWay(next)) setAddWay(next);
    setSection(next);
  };
  const { status, base, draft, changed, publishing, notice } = workshop;
  const { picks, now } = useStudioPorts();
  const refresh = useRefresh(draft, workshop.apply, section);
  const backup = useBackup(uid);
  // Google's window has to be asked for in the click itself, before publishing starts.
  const publish = () => {
    const save = backup.afterPublish();
    void workshop.publish().then((published) => published && save?.(published));
  };

  // Guest picks hold YouTube data too, so old ones are deleted. A failure is tried again next time.
  useEffect(() => {
    void picks.removeOlderThan(uid, now() - STALE_AFTER_DAYS * 86_400_000).catch(() => undefined);
  }, [picks, uid, now]);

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

  const due = dueForRefresh(draft.songs, now()).length;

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
          <button className="primary" disabled={!changed || publishing} onClick={publish}>
            {publishing ? 'Publishing…' : 'Publish'}
          </button>
          <button disabled={!changed || publishing} onClick={workshop.discard}>Discard changes</button>
        </div>
        {base.outdated && (
          <div>
            <p className="muted">
              Your library is saved in an older format. Updating it publishes it again, with each singer stored once
              {changed ? ', along with your unpublished changes' : ''}. Do this when no party is running, then reload the TV
              and phones.
            </p>
            <button disabled={publishing} onClick={publish}>Update library format</button>
          </div>
        )}
        {backup.message && <p role={backup.message.kind === 'error' ? 'alert' : 'status'}>{backup.message.text}</p>}
        {notice?.kind === 'error' && (
          <div>
            <p role="alert">{notice.text}</p>
            {notice.reload && <button onClick={workshop.reload}>Reload library</button>}
          </div>
        )}
      </div>

      {(due > 0 || refresh.result) && (
        <div className="publish-bar" role="region" aria-label="Refresh">
          {due > 0 && (
            <>
              <p>
                {due === 1 ? '1 song needs' : `${due} songs need`} refreshing. YouTube’s details may be kept for 30 days only.
                {refresh.hasKey === false && ' Add your YouTube API key on the Settings tab to refresh them.'}
              </p>
              <div className="row">
                <button className="primary" disabled={refresh.busy} onClick={() => void refresh.run()}>
                  {refresh.busy ? 'Checking…' : 'Refresh now'}
                </button>
              </div>
            </>
          )}
          {refresh.result && <p role={refresh.result.kind === 'error' ? 'alert' : 'status'}>{refresh.result.text}</p>}
        </div>
      )}

      <div role="tablist" aria-label="Studio" className="studio-tabs">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === 'add' ? isAddWay(section) : section === s.id}
            onClick={() => {
              setAsk('');
              go(s.id === 'add' ? addWay : s.id);
            }}
          >
            <s.Icon />
            {s.label}
          </button>
        ))}
      </div>
      {isAddWay(section) && (
        <div role="tablist" aria-label="Add songs" className="studio-tabs studio-subtabs">
          {ADD_WAYS.map((w) => (
            <button key={w.id} role="tab" aria-selected={section === w.id} onClick={() => { setAsk(''); go(w.id); }}>
              <w.Icon />
              {w.label}
            </button>
          ))}
        </div>
      )}

      <PreviewProvider>
      <div role="tabpanel">
        {section === 'songs' && <SongsPanel library={draft} apply={workshop.apply} />}
        {section === 'add' && <AddPanel library={draft} apply={workshop.apply} />}
        {section === 'curator' && <CuratorPanel uid={uid} library={draft} apply={workshop.apply} initialPrompt={ask} />}
        {section === 'reports' && (
          <ReportsPanel uid={uid} library={draft} apply={workshop.apply} refresh={refresh} onAsk={(text) => { setAsk(text); go('curator'); }} />
        )}
        {section === 'picks' && <GuestPicksPanel uid={uid} library={draft} apply={workshop.apply} />}
        {section === 'lists' && <ListsPanel library={draft} apply={workshop.apply} />}
        {section === 'transfer' && <TransferPanel library={draft} setLibrary={workshop.setDraft} backup={backup} />}
        {section === 'settings' && (
          <>
            <SettingsPanel />
            <section className="settings">
              <AiSettings />
            </section>
          </>
        )}
      </div>
      </PreviewProvider>
      <p className="muted"><a href={`${import.meta.env.BASE_URL}privacy`} target="_blank" rel="noreferrer">Privacy</a></p>
      <UpdatePrompt />
    </main>
  );
}
