import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sendControl, startParty } from '../../core/commands';
import { describeItem } from '../../core/library';
import type { Room } from '../../core/model';
import { joinPath } from '../../core/roomCode';
import { connectAuth, connectRoom, loadLibrary, useAuthStore, useLibraryStore, useRoomStore } from '../hooks/stores';
import { NotAllowedToHostError } from '../../ports/RoomSync';
import { usePorts } from '../ports';
import { Wordmark } from '../Brand';
import { QrCode } from './QrCode';
import { clearSession, loadSession, saveSession, type StageSession } from './session';
import { StageController, type LogLine } from './stageController';
import { SpotlightIcon } from './SpotlightIcon';
import { enterFullscreen, exitFullscreen, useFullscreen } from './useFullscreen';
import { useWakeLock } from './useWakeLock';

// How many songs the full-screen corner box lists under "Up next".

export default function Stage() {
  const { auth, library } = usePorts();
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const [signInError, setSignInError] = useState<string | null>(null);

  useEffect(() => connectAuth(auth), [auth]);
  // Stage's own library is the signed-in host's.
  const hostUid = user?.isHost ? user.uid : undefined;
  useEffect(() => {
    if (hostUid) void loadLibrary(library, hostUid);
  }, [library, hostUid]);

  if (!ready) return <main className="screen" data-testid="stage">Loading…</main>;

  if (!user?.isHost) {
    return (
      <main className="screen" data-testid="stage">
        <Wordmark height={88} />
        <h1>Stage</h1>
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
        // Parties left behind are cleared away once this one is up. A failure is tried again next time.
        const show = (next: StageSession) => {
          setSession(next);
          void sync.removeExpiredRooms(next.code).catch(() => undefined);
        };
        const saved = loadSession();
        if (saved && (await roomIsOurs(sync, saved.code, hostUid))) {
          show(saved);
          return;
        }
        clearSession();
        const created = await sync.createRoom();
        const fresh = { code: created.code, joinKey: created.joinKey };
        saveSession(fresh);
        show(fresh);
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
        <Wordmark height={64} />
        <p className="party-emoji" aria-hidden="true">🎤🎉</p>
        <h1>Party ended</h1>
        <p>Thanks for singing!</p>
        <button autoFocus className="big-button" onClick={newParty}>Start a new party</button>
      </main>
    );
  }
  if (notAllowed) {
    return (
      <main className="screen" data-testid="stage">
        <Wordmark height={64} />
        <h1>Stage</h1>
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
  const { sync, createPlayer, picks } = usePorts();
  const room = useRoomStore((s) => s.room);
  const status = useRoomStore((s) => s.status);
  const songs = useLibraryStore((s) => s.byId);
  const [started, setStarted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [log, setLog] = useState<readonly LogLine[]>([]);
  const fullscreen = useFullscreen();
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
      schedule: (fn, ms) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
      // A nicety for the host's inbox: if it cannot be saved, the party carries on.
      onLinkSung: (pick) => {
        const host = useRoomStore.getState().room?.hostUid;
        if (host) void picks.record(host, pick).catch(() => undefined);
      },
    });
    controllerRef.current = controller;
    controller.subscribe((s) => setAutoplayBlocked(s.autoplayBlocked));
    if (debug) controller.onLog(setLog);
    const current = useRoomStore.getState().room;
    if (current) controller.onRoom(current);
  }, [started, sync, session.code, createPlayer, picks, debug]);

  useEffect(() => {
    if (room) controllerRef.current?.onRoom(room);
  }, [room]);
  useEffect(() => () => controllerRef.current?.dispose(), []);

  const start = useCallback(() => {
    enterFullscreen();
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
    <main className={fullscreen ? 'stage fullscreen' : 'stage'} data-testid="stage">
      <section className="stage-main">
        {/* Only the YouTube player lives in this frame. The one thing drawn over the video is the
            small full-screen box (fs-overlay) below; it is a sibling of this frame, never inside it. */}
        <div className="player-frame" hidden={!started} data-testid="player-frame">
          <div ref={mountRef} />
        </div>
        {!started && (
          <button autoFocus className="start-party" onClick={start}>
            <SpotlightIcon />
            Start the party
          </button>
        )}
        {/* The one thing allowed over the video: in full screen there is no side rail, so the room
            current song and Up next sit in the top-right corner, apart from the player frame. */}
        {fullscreen && started && (
          <aside className="fs-overlay" data-testid="fs-overlay" aria-label="Now singing and up next">
            <button className="fs-exit" onClick={exitFullscreen} aria-label="Exit full screen" title="Exit full screen">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              </svg>
            </button>
            {nowItem && room.now ? (
              <>
                <p className="fs-song">{label(nowItem).title}</p>
                <p className="fs-singer">
                  <span className="avatar" aria-hidden="true">{iconOf(nowItem.singerUid)}</span> {nameOf(nowItem.singerUid)}
                </p>
              </>
            ) : (
              <p className="fs-singer">Add a song now</p>
            )}
            <h2 className="fs-heading">Up next</h2>
            {upNext.length === 0 ? (
              <p className="fs-next">Nothing queued yet</p>
            ) : (
              <>
                <p className="fs-upnext">
                  <span className="avatar" aria-hidden="true">{iconOf(upNext[0]!.singerUid)}</span> <strong>{nameOf(upNext[0]!.singerUid)}</strong> · {label(upNext[0]!).title}
                </p>
                {upNext.length > 1 && <p className="fs-next">and {upNext.length - 1} more</p>}
              </>
            )}
            {room.settings.videoQr && (
              <div className="fs-join">
                <QrCode value={joinUrl} size={180} />
                <p>Scan to join · <strong>{session.code}</strong></p>
              </div>
            )}
            {autoplayBlocked && (
              <button className="fs-button" onClick={() => controllerRef.current?.resumePlayback()}>
                Tap to resume
              </button>
            )}
          </aside>
        )}
      </section>

      <aside className="rail">
        <div className="rail-top">
          <Wordmark height={40} />
          <button className="fs-toggle" onClick={enterFullscreen} aria-label="Full screen" title="Full screen">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            </svg>
          </button>
        </div>
        <section className="join">
          <QrCode value={joinUrl} />
          <p className="room-code" aria-label="Room code">{session.code}</p>
          <p className="join-hint">Scan to join, or open {new URL(import.meta.env.BASE_URL, window.location.origin).host + import.meta.env.BASE_URL} and type the code</p>
        </section>

        {nowItem && room.now && (
          <section className="now-card" data-testid="now-card">
            <h2>{room.now.state === 'next-up' ? 'Next up' : room.now.state === 'paused' ? 'Paused' : 'Now singing'}</h2>
            <p className="song">{label(nowItem).title}</p>
            <p className="singer">
              <span className="avatar" aria-hidden="true">{iconOf(nowItem.singerUid)}</span> {nameOf(nowItem.singerUid)}
            </p>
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
