import { useEffect, useRef, useState } from 'react';
import { describeLinkFailure, parseYouTubeLink } from '../../core/links';
import { describeLookupFailure, linksAllowed } from '../../core/linkSongs';
import type { Room, Song } from '../../core/model';
import { usePorts } from '../ports';
import { useLibraryStore } from '../hooks/stores';
import type { RoomActions } from './useRoomActions';

type Found =
  | { kind: 'library'; song: Song }
  | { kind: 'link'; videoId: string; title: string; channel: string };

// "Paste a YouTube link": for a song that is not in the host's library. A guest finds the song in
// their own YouTube app, copies the link, and pastes it here. The link is checked with YouTube
// (it must exist and be allowed to play outside YouTube); a song the library already has is added
// as the library song.
export function LinkAdder({ room, actions }: { room: Room; actions: RoomActions }) {
  const { links } = usePorts();
  const songs = useLibraryStore((s) => s.byId);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const attempt = useRef(0);

  // A new check replaces an old one that is still waiting for YouTube.
  const check = async (input: string) => {
    const mine = ++attempt.current;
    setFound(null);
    const parsed = parseYouTubeLink(input);
    if (!parsed.ok) {
      setProblem(describeLinkFailure(parsed.reason));
      return;
    }
    setProblem(null);
    const known = songs.get(parsed.videoId);
    if (known && known.status === 'live') {
      setFound({ kind: 'library', song: known });
      return;
    }
    setBusy(true);
    const result = await links.lookup(parsed.videoId);
    if (mine !== attempt.current) return;
    setBusy(false);
    if (result.ok) setFound({ kind: 'link', videoId: parsed.videoId, title: result.title, channel: result.channel });
    else setProblem(describeLookupFailure(result.reason));
  };

  // Opening reads the clipboard (the tap gives permission). If it holds a link, check it now.
  const openPanel = async () => {
    setOpen(true);
    setProblem(null);
    setFound(null);
    try {
      const pasted = (await navigator.clipboard?.readText?.()) ?? '';
      if (pasted && parseYouTubeLink(pasted).ok) {
        setText(pasted);
        void check(pasted);
      }
    } catch {
      // Some browsers refuse; the guest pastes into the box instead.
    }
  };

  useEffect(() => () => void attempt.current++, []);

  if (!linksAllowed(room.settings)) {
    return <p className="muted">The host has turned off adding songs by link.</p>;
  }
  if (!open) {
    return <button className="link-button" onClick={() => void openPanel()}>Paste a YouTube link</button>;
  }

  const close = () => {
    attempt.current++;
    setOpen(false);
    setText('');
    setFound(null);
    setProblem(null);
    setBusy(false);
  };

  const add = async () => {
    if (!found) return;
    const ok = found.kind === 'library' ? await actions.add(found.song) : await actions.addLink(found.videoId, { title: found.title, channel: found.channel });
    if (ok) close();
  };

  return (
    <section className="link-adder" aria-label="Add a song by link">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void check(text);
        }}
      >
        <label>
          YouTube link
          <input value={text} placeholder="Paste the link here" inputMode="url" autoComplete="off" onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="row">
          <button type="submit" disabled={busy}>Check link</button>
          <button type="button" onClick={close}>Cancel</button>
        </div>
      </form>

      {busy && <p role="status">Checking the link…</p>}
      {problem && <p role="alert">{problem}</p>}
      {found && (
        <div className="link-found">
          {found.kind === 'library' ? (
            <p>
              <strong>{found.song.title}</strong> by {found.song.artist} is already in the library.
            </p>
          ) : (
            <>
              <img src={`https://i.ytimg.com/vi/${found.videoId}/mqdefault.jpg`} alt="" width={160} height={90} />
              <p>
                <strong>{found.title}</strong>
                {found.channel && <span className="muted"> · {found.channel}</span>}
              </p>
            </>
          )}
          <button className="primary" onClick={() => void add()}>Add to Now Playing</button>
        </div>
      )}
    </section>
  );
}
