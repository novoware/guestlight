import { useCallback, useEffect, useState } from 'react';
import type { GuestPick } from '../../core/linkSongs';
import type { LibraryData } from '../../core/libraryEdit';
import { describeProblem, videoProblem, type YouTubeVideo } from '../../core/youtubeVideo';
import { AddForm } from './AddPanel';
import { ConfirmButton } from '../Confirm';
import type { Apply } from './messages';
import { PreviewAction, usePreview } from './Preview';
import { useStudioPorts } from './studioPorts';
import { describeYouTubeError, useYouTube } from './useYouTube';

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

// Songs guests brought by link that the room then sang to the end. The host keeps the good ones
// (the same Add form as anywhere else, with the facts fetched from YouTube) or dismisses them.
// The inbox is read when this tab opens: one read per pick.
export function GuestPicksPanel({ uid, library, apply }: { uid: string; library: LibraryData; apply: Apply }) {
  const { picks } = useStudioPorts();
  const yt = useYouTube();
  const preview = usePreview();
  const [list, setList] = useState<GuestPick[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<YouTubeVideo | null>(null);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    picks.list(uid).then(setList, () => setFailed(true));
  }, [picks, uid]);
  useEffect(load, [load]);

  const keep = async (pick: GuestPick) => {
    if (!yt.data) {
      setNote({ kind: 'error', text: 'To keep a song, add your YouTube API key on the Settings tab first. Studio checks the video with YouTube before it joins your library.' });
      return;
    }
    setBusy(pick.id);
    setNote(null);
    try {
      const [video] = await yt.data.videos([pick.id]);
      if (!video) setNote({ kind: 'error', text: 'YouTube no longer has that video.' });
      else {
        const problem = videoProblem(video);
        if (problem) setNote({ kind: 'error', text: describeProblem(problem) });
        else setKeeping(video);
      }
    } catch (error) {
      setNote({ kind: 'error', text: describeYouTubeError(error) });
    } finally {
      setBusy(null);
    }
  };

  const dismiss = async (pick: GuestPick) => {
    try {
      await picks.dismiss(uid, pick.id);
      setList((l) => l?.filter((p) => p.id !== pick.id) ?? null);
    } catch {
      setNote({ kind: 'error', text: 'Could not dismiss that one. Check your connection and try again.' });
    }
  };

  if (failed) {
    return (
      <section>
        <p role="alert">Could not open the guest picks. Check your connection and try again.</p>
        <button onClick={load}>Try again</button>
      </section>
    );
  }
  if (!list || !yt.loaded) return <p className="muted">Loading…</p>;

  return (
    <section className="guest-picks">
      <p className="muted">
        Songs guests brought by link that the room sang to the end. Keep the good ones to add them to your library.
      </p>
      {note && <p role={note.kind === 'error' ? 'alert' : 'status'}>{note.text}</p>}
      {keeping && (
        <AddForm
          key={keeping.id}
          video={keeping}
          library={library}
          apply={apply}
          onDone={(title) => {
            setKeeping(null);
            setNote({ kind: 'ok', text: `Added “${title}”. Publish to share it with guests.` });
          }}
          onCancel={() => setKeeping(null)}
        />
      )}
      {list.length === 0 ? (
        <p className="muted" data-testid="no-picks">No guest picks yet. Songs guests add by link show up here after they are sung.</p>
      ) : (
        <ul className="finder-results">
          {list.map((pick) => {
            const inLibrary = library.songs.some((s) => s.id === pick.id);
            return (
              <li key={pick.id} className={preview.videoId === pick.id ? 'previewing' : undefined}>
                <PreviewAction videoId={pick.id}>
                  {inLibrary ? (
                    <span>Already in your library</span>
                  ) : (
                    <button className="primary" disabled={busy === pick.id} onClick={() => void keep(pick)}>
                      {busy === pick.id ? 'Checking…' : 'Keep'}
                    </button>
                  )}
                </PreviewAction>
                <img src={`https://i.ytimg.com/vi/${pick.id}/mqdefault.jpg`} alt="" width={120} height={68} loading="lazy" />
                <div className="song-main">
                  <h3>{pick.title}</h3>
                  <p className="muted">
                    {pick.channel}
                    {pick.durationSec ? ` · ${clock(pick.durationSec)}` : ''} · sung {pick.times === 1 ? 'once' : `${pick.times} times`}
                  </p>
                  {inLibrary && <p className="muted">Already in your library.</p>}
                </div>
                <div className="row">
                  <button aria-label={`Preview ${pick.title}`} onClick={() => preview.show({ videoId: pick.id, title: pick.title, sub: pick.channel })}>Preview</button>
                  <button aria-label={`Keep ${pick.title}`} className="primary" disabled={inLibrary || busy === pick.id} onClick={() => void keep(pick)}>
                    {busy === pick.id ? 'Checking…' : 'Keep'}
                  </button>
                  <ConfirmButton label="Dismiss" confirmLabel="Yes, dismiss" onConfirm={() => void dismiss(pick)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
