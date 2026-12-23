import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { isStageOffline } from '../../core/eta';
import { keyFromHash, normalizeRoomCode } from '../../core/roomCode';
import { connectAuth, connectRoom, loadLibrary, useAuthStore, useLibraryStore, useRoomStore } from '../hooks/stores';
import { UpdatePrompt } from '../hooks/UpdatePrompt';
import { usePorts } from '../ports';
import { Wordmark } from '../Brand';
import { BrowseTab } from './BrowseTab';
import { FindTab } from './FindTab';
import { JoinForm } from './JoinForm';
import { MeTab } from './MeTab';
import { NowPlayingTab, durationOf } from './NowPlayingTab';
import { useNow } from './useNow';
import { useRoomActions } from './useRoomActions';

type Tab = 'find' | 'browse' | 'now' | 'me';
const TABS: { id: Tab; label: string }[] = [
  { id: 'find', label: 'Find' },
  { id: 'browse', label: 'Browse' },
  { id: 'now', label: 'Now Playing' },
  { id: 'me', label: 'Me' },
];

export default function Remote() {
  const { code: rawCode } = useParams<{ code: string }>();
  const { hash } = useLocation();
  const code = normalizeRoomCode(rawCode ?? '');
  const joinKey = keyFromHash(hash);
  const { auth, sync, library } = usePorts();
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const room = useRoomStore((s) => s.room);
  const status = useRoomStore((s) => s.status);
  const [attempt, setAttempt] = useState(0); // bumped after joining, to listen to the room again
  const signingIn = useRef(false);
  const wasIn = useRef(false); // true once this phone has been inside the party

  useEffect(() => connectAuth(auth), [auth]);
  // The library belongs to the host, so a phone loads it once it is in the room and knows whose it is.
  const hostUid = room?.hostUid;
  useEffect(() => {
    if (hostUid) void loadLibrary(library, hostUid);
  }, [library, hostUid]);
  // Guests need no account: sign in anonymously, quietly. The host's phone keeps its Google sign-in.
  useEffect(() => {
    if (ready && !user && !signingIn.current) {
      signingIn.current = true;
      void auth.signInGuest().finally(() => (signingIn.current = false));
    }
  }, [ready, user, auth]);
  useEffect(() => (code && user ? connectRoom(sync, code) : undefined), [sync, code, user?.uid, attempt]);

  if (!code) {
    return (
      <main className="remote" data-testid="remote">
        <Wordmark height={48} />
        <p role="alert">That party link does not look right. Scan the QR code on the TV again.</p>
        <UpdatePrompt />
      </main>
    );
  }
  if (room && user?.uid && room.singers[user.uid]) wasIn.current = true;
  if (!room && wasIn.current && status !== 'idle' && status !== 'loading') {
    return (
      <main className="remote ended" data-testid="remote">
        <Wordmark height={56} />
        <p className="party-emoji" aria-hidden="true">🎤🎉</p>
        <h1>This party has ended</h1>
        <p>Thanks for singing!</p>
        <UpdatePrompt />
      </main>
    );
  }
  if (!user || status === 'idle' || status === 'loading') {
    return <main className="remote" data-testid="remote">Opening the party…</main>;
  }
  if (!room || !room.singers[user.uid]) {
    return <JoinForm code={code} joinKey={joinKey} onJoined={() => setAttempt((a) => a + 1)} />;
  }
  return <Party code={code} uid={user.uid} isHost={user.isHost && room.hostUid === user.uid} />;
}

function Party({ code, uid, isHost }: { code: string; uid: string; isHost: boolean }) {
  const room = useRoomStore((s) => s.room)!;
  const songs = useLibraryStore((s) => s.byId);
  const [tab, setTab] = useState<Tab>('find');
  const nowMs = useNow();
  const actions = useRoomActions(code, room);
  const offline = isStageOffline(room, durationOf(songs), nowMs);

  return (
    <main className="remote" data-testid="remote">
      <header>
        <h1 className="brand-h1">
          <Wordmark height={34} />
        </h1>
        <span className="muted">Room {code}</span>
      </header>

      {!room.started && <p className="banner" role="status">Waiting for the host to start the party. You can add songs now.</p>}
      {room.started && offline && <p className="banner" role="status">The TV looks offline. The list will carry on when it is back.</p>}
      {actions.message && (
        <p className="banner error" role="alert">
          {actions.message} <button onClick={actions.dismiss}>OK</button>
        </p>
      )}

      <div role="tablist" className="tabs">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === 'find' && <FindTab room={room} uid={uid} actions={actions} />}
        {tab === 'browse' && <BrowseTab room={room} uid={uid} actions={actions} />}
        {tab === 'now' && <NowPlayingTab room={room} songs={songs} uid={uid} isHost={isHost} actions={actions} nowMs={nowMs} />}
        {tab === 'me' && <MeTab room={room} songs={songs} uid={uid} isHost={isHost} actions={actions} />}
      </div>
      <UpdatePrompt />
    </main>
  );
}
