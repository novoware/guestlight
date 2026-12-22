import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sendControl, startParty } from '../../core/commands';
import { describeItem } from '../../core/library';
import type { Room } from '../../core/model';
import { joinPath } from '../../core/roomCode';
import { connectAuth, connectRoom, loadLibrary, useAuthStore, useLibraryStore, useRoomStore } from '../hooks/stores';
import { NotAllowedToHostError } from '../../ports/RoomSync';
import { usePorts } from '../ports';
import { QrCode } from './QrCode';
import { clearSession, loadSession, saveSession, type StageSession } from './session';
import { StageController, type LogLine } from './stageController';
import { useWakeLock } from './useWakeLock';

export default function Stage() {
  const { auth, library } = usePorts();
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const [signInError, setSignInError] = useState<string | null>(null);

  useEffect(() => connectAuth(auth), [auth]);
  useEffect(() => {
    void loadLibrary(library);
  }, [library]);

  if (!ready) return <main className="screen" data-testid="stage">Loading…</main>;

  if (!user?.isHost) {
    return (
      <main className="screen" data-testid="stage">
        <h1>GuestLight Stage</h1>
        <p>Sign in with Google to host a party on this screen.</p>
        <button
          autoFocus
          className="big-button"
          onClick={() => {
            setSignInError(null);
            auth.signInHost().catch((e: unknown) => setSignInError(e instanceof Error ? e.message : 'Sign-in failed'));
          }}
        >
          Sign in with Google
        </button>
        {signInError && <p role="alert">{signInError}</p>}
      </main>
    );
  }
  return <StageRoom hostUid={user.uid} />;
}

// Finds the party to run: the saved one if it is still ours and alive, otherwise a new one.
function StageRoom({ hostUid }: { hostUid: string }) {
  const { sync, auth } = usePorts();
  const [session, setSession] = useState<StageSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notAllowed, setNotAllowed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [ended, setEnded] = useState(false);
  const starting = useRef<number | null>(null);

  useEffect(() => {
    if (ended || starting.current === generation) return; // React StrictMode runs effects twice; make one room
    starting.current = generation;
    void (async () => {
      try {
        const saved = loadSession();
        if (saved && (await roomIsOurs(sync, saved.code, hostUid))) {
          setSession(saved);
          return;
        }
        clearSession();
        const created = await sync.createRoom();
        const fresh = { code: created.code, joinKey: created.joinKey };
        saveSession(fresh);
        setSession(fresh);
      } catch (e) {
        if (e instanceof NotAllowedToHostError) setNotAllowed(true);
        else setError(e instanceof Error ? e.message : 'Could not start a party');
      }
    })();
  }, [sync, hostUid, generation, ended]);

  const newParty = () => {
    clearSession();
    setSession(null);
    setEnded(false);
    setGeneration((g) => g + 1);
  };

  if (ended) {
    return (
      <main className="screen" data-testid="stage">
        <h1>Party ended</h1>
        <p>Thanks for singing!</p>
        <button autoFocus className="big-button" onClick={newParty}>Start a new party</button>
      </main>
    );
  }
  if (notAllowed) {
    return (
      <main className="screen" data-testid="stage">
        <h1>GuestLight Stage</h1>
        <p role="alert">This Google account is not allowed to host parties. Ask the owner to add you, then reload this page.</p>
        <button className="big-button" onClick={() => void auth.signOut()}>Use a different account</button>
      </main>
    );
  }
  if (error) return <main className="screen" data-testid="stage"><p role="alert">{error}</p></main>;
  if (!session) return <main className="screen" data-testid="stage">Setting up the party…</main>;
  return (
    <StageParty
      key={session.code}
      session={session}
      onEnded={() => {
        clearSession();
        setSession(null);
        setEnded(true);
      }}
      onGone={newParty}
    />
  );
}

function roomIsOurs(sync: ReturnType<typeof usePorts>['sync'], code: string, hostUid: string): Promise<boolean> {
  return new Promise((resolve) => {
    const stop = sync.watch(
      code,
      (room) => {
        stop();
        resolve(!!room && room.hostUid === hostUid && room.expiresAt > Date.now());
      },
      () => resolve(false),
    );
  });
}

function StageParty({ session, onEnded, onGone }: { session: StageSession; onEnded: () => void; onGone: () => void }) {
  const { sync, createPlayer } = usePorts();
  const room = useRoomStore((s) => s.room);
  const status = useRoomStore((s) => s.status);
  const songs = useLibraryStore((s) => s.byId);
  const [started, setStarted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [log, setLog] = useState<readonly LogLine[]>([]);
  // Open /stage?debug=1 to see what the player says, for finding out why a song went wrong.
  const debug = useMemo(() => new URLSearchParams(window.location.search).has('debug'), []);
  const mountRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<StageController | null>(null);

  useEffect(() => connectRoom(sync, session.code), [sync, session.code]);
  useWakeLock(started);

  // The player is created once, right after the tap, and songs are loaded into it from then on.
  useLayoutEffect(() => {
    if (!started || controllerRef.current || !mountRef.current) return;
    const controller = new StageController({
      sync,
      code: session.code,
      player: createPlayer(mountRef.current),
      now: Date.now,
      durationSec: (item) =>
        item.source === 'link' ? item.meta?.durationSec : useLibraryStore.getState().byId.get(item.songId)?.durationSec,
      schedule: (fn, ms) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
    });
    controllerRef.current = controller;
    controller.subscribe((s) => setAutoplayBlocked(s.autoplayBlocked));
    if (debug) controller.onLog(setLog);
    const current = useRoomStore.getState().room;
    if (current) controller.onRoom(current);
  }, [started, sync, session.code, createPlayer, debug]);

  useEffect(() => {
    if (room) controllerRef.current?.onRoom(room);
  }, [room]);
  useEffect(() => () => controllerRef.current?.dispose(), []);

  const start = useCallback(() => {
    void document.documentElement.requestFullscreen?.().catch(() => {});
    setStarted(true);
    // Tell the phones, once. A reload of a party that already started has nothing to say.
    if (!useRoomStore.getState().room?.started) {
      void sync.run(session.code, (r, ctx, actor) => startParty(r, actor, ctx));
    }
  }, [sync, session.code]);

  // TV remote keys: Enter starts the party; the media keys pause and skip.
  useEffect(() => {
    const send = (cmd: 'pause' | 'resume' | 'skip') =>
      void sync.run(session.code, (r, ctx, actor) => sendControl(r, actor, { cmd }, ctx));
    const onKey = (e: KeyboardEvent) => {
      const current = useRoomStore.getState().room;
      if (!started && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        start();
      } else if (started && e.key === 'MediaPlayPause') send(current?.now?.state === 'paused' ? 'resume' : 'pause');
      else if (started && e.key === 'MediaTrackNext') send('skip');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [started, start, sync, session.code]);

  if (status === 'loading' || status === 'idle') return <main className="screen" data-testid="stage">Opening the room…</main>;
  if (status === 'error' || !room) {
    return (
      <main className="screen" data-testid="stage">
        <p role="alert">The room is gone.</p>
        <button className="big-button" onClick={onGone}>Start a new party</button>
      </main>
    );
  }

  const joinUrl = new URL(`${import.meta.env.BASE_URL}${joinPath(session.code, session.joinKey)}`, window.location.origin).href;
  const nameOf = (uid: string) => room.singers[uid]?.name ?? 'Someone';
  // The icon they picked on their phone. Decorative: the name already says who it is.
  const iconOf = (uid: string) => room.singers[uid]?.avatar;
  const label = (item: Room['queue'][number]) => describeItem(item, songs);
  const nowItem = room.now ? room.queue[0] : undefined;
  const upNext = room.queue.slice(room.now ? 1 : 0);

  return (
    <main className="stage" data-testid="stage">
      <section className="stage-main">
        {/* Only the YouTube player lives in this frame. Nothing is ever drawn over it. */}
        <div className="player-frame" hidden={!started} data-testid="player-frame">
          <div ref={mountRef} />
        </div>
        {!started && (
          <button autoFocus className="start-party" onClick={start}>
            Start the party
          </button>
        )}
      </section>

      <aside className="rail">
        <section className="join">
          <QrCode value={joinUrl} />
          <p className="room-code" aria-label="Room code">{session.code}</p>
          <p className="join-hint">Scan to join, or open {new URL(import.meta.env.BASE_URL, window.location.origin).host + import.meta.env.BASE_URL} and type the code</p>
        </section>

        {nowItem && room.now && (
          <section className="now-card" data-testid="now-card">
            <h2>{room.now.state === 'next-up' ? 'Next up' : room.now.state === 'paused' ? 'Paused' : 'Now singing'}</h2>
            <p className="singer">
              <span className="avatar" aria-hidden="true">{iconOf(nowItem.singerUid)}</span> {nameOf(nowItem.singerUid)}
            </p>
            <p className="song">{label(nowItem).title}</p>
          </section>
        )}

        {autoplayBlocked && (
          <button className="big-button" onClick={() => controllerRef.current?.resumePlayback()}>
            Tap to resume
          </button>
        )}

        <section className="up-next">
          <h2>Up next</h2>
          {upNext.length === 0 ? (
            <p className="muted">Nothing queued yet. Scan the code to add a song.</p>
          ) : (
            <ol>
              {upNext.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <span className="avatar" aria-hidden="true">{iconOf(item.singerUid)}</span> <strong>{nameOf(item.singerUid)}</strong> · {label(item).title}
                </li>
              ))}
              {upNext.length > 8 && <li className="muted">and {upNext.length - 8} more</li>}
            </ol>
          )}
        </section>

        {debug && (
          <section className="stage-log" aria-label="Player log">
            <h2>Player log (newest first)</h2>
            <ol>
              {[...log].reverse().map((line, i) => (
                <li key={i}>
                  <span className="muted">+{line.sec}s</span> {line.text}
                </li>
              ))}
            </ol>
          </section>
        )}

        {started && (
          <section className="end">
            {confirmEnd ? (
              <>
                <button
                  onClick={() => {
                    void sync.endRoom(session.code).finally(onEnded);
                  }}
                >
                  Yes, end the party
                </button>
                <button onClick={() => setConfirmEnd(false)}>Keep going</button>
              </>
            ) : (
              <button onClick={() => setConfirmEnd(true)}>End party</button>
            )}
          </section>
        )}
      </aside>
    </main>
  );
}
