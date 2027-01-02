import { useState } from 'react';
import { karaokeQuery } from '../../core/curator';
import { chooseVideo, usableCandidates } from '../../core/matching';
import { removeSongs, replaceSong, type LibraryData } from '../../core/libraryEdit';
import type { Song } from '../../core/model';
import { replacementSong, type YouTubeVideo } from '../../core/youtubeVideo';
import { ConfirmButton } from '../Confirm';
import type { Apply } from './messages';
import { usePreview } from './Preview';
import { useStudioPorts } from './studioPorts';
import { useAi } from './useAi';
import { describeYouTubeError, useYouTube } from './useYouTube';
import { VideoFinder } from './VideoFinder';

// Songs whose videos stopped playing. The host removes them or points them at a
// working video of the same song, keeping their tags and their place in every list.
export function BrokenSongs({ library, apply }: { library: LibraryData; apply: Apply }) {
  const broken = library.songs.filter((s) => s.status === 'broken');
  const [replacing, setReplacing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const yt = useYouTube();
  const ai = useAi();
  if (broken.length === 0) return null;

  return (
    <section className="broken-songs" aria-label="Broken songs">
      <h2>Broken songs ({broken.length})</h2>
      <p className="muted">These stopped playing, so guests cannot see them. Replace each with a working video, or remove it.</p>
      {note && <p role="alert">{note}</p>}
      <ul>
        {broken.map((song) => (
          <li key={song.id}>
            <div className="song-main">
              <h3>{song.title}</h3>
              <p className="muted">{song.artist}</p>
            </div>
            <div className="row">
              <button aria-label={`Replace ${song.title}`} onClick={() => setReplacing(replacing === song.id ? null : song.id)}>
                {replacing === song.id ? 'Close' : 'Replace…'}
              </button>
              <ConfirmButton
                label="Remove"
                confirmLabel="Yes, remove"
                onConfirm={() => setNote(apply((l) => removeSongs(l, [song.id])))}
              />
            </div>
            {yt.data && (
              <SuggestedReplacement song={song} library={library} apply={apply} yt={yt} ai={ai.ai} onDone={setNote} />
            )}
            {replacing === song.id && (
              <Replacement
                song={song}
                library={library}
                onPick={(result) => {
                  setNote(result);
                  if (!result) setReplacing(null);
                }}
                apply={apply}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Replacement({
  song, library, apply, onPick,
}: {
  song: Song;
  library: LibraryData;
  apply: Apply;
  onPick: (problem: string | null) => void;
}) {
  const { now } = useStudioPorts();
  return (
    <VideoFinder
      library={library}
      ignoreId={song.id}
      initialQuery={`${song.artist} ${song.title} karaoke`}
      pickLabel="Use this video for"
      onPick={(video) => onPick(apply((l) => replaceSong(l, song.id, replacementSong(song, video, now()))))}
    />
  );
}

// One search for another video of a broken song. The AI chooses among what was found, or the
// titles decide when there is no AI key. Nothing changes until the host takes it.
function SuggestedReplacement({
  song, library, apply, yt, ai, onDone,
}: {
  song: Song;
  library: LibraryData;
  apply: Apply;
  yt: ReturnType<typeof useYouTube>;
  ai: ReturnType<typeof useAi>['ai'];
  onDone: (problem: string | null) => void;
}) {
  const { now } = useStudioPorts();
  const preview = usePreview();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ video?: YouTubeVideo } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const suggest = async () => {
    if (!yt.data) return;
    setBusy(true);
    setError(null);
    try {
      const videos = await yt.data.search(karaokeQuery(song.artist, song.title, song.language));
      yt.countSearch();
      const taken = new Set(library.songs.map((s) => s.id));
      // Aliases count as singer names only: a title must still match the song's own title.
      const wanted = { title: song.title, artist: song.artist, artistAliases: song.aliases, durationSec: song.durationSec };
      const candidates = usableCandidates(wanted, videos.filter((v) => !taken.has(v.id))).slice(0, 5);
      let pick: number | null | undefined;
      if (ai && candidates.length) {
        const facts = candidates.map(({ title, channel, durationSec }) => ({ title, channel, durationSec }));
        const asked = { title: song.title, artist: song.artist, language: song.language, genres: [], artistAliases: song.aliases, durationSec: song.durationSec };
        pick = await ai.pick([{ song: asked, videos: facts }]).then((p) => p[0], () => undefined);
      }
      setFound({ video: chooseVideo(wanted, candidates, pick) });
    } catch (e) {
      setError(describeYouTubeError(e));
    } finally {
      setBusy(false);
    }
  };

  const video = found?.video;
  return (
    <div className="suggested">
      {!found && (
        <button aria-label={`Find a replacement for ${song.title}`} disabled={busy || yt.searchesLeft === 0} onClick={() => void suggest()}>
          {busy ? 'Searching…' : ai ? 'Find a replacement with AI (1 search)' : 'Find a replacement (1 search)'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {found && !video && <p className="muted">No clear match found. Use Replace… to look yourself.</p>}
      {video && (
        <div className="row">
          <p>{video.title} — {video.channel}</p>
          <button aria-label={`Preview replacement for ${song.title}`} onClick={() => preview.show({ videoId: video.id, title: song.title, sub: video.title })}>Preview</button>
          <button
            className="primary"
            aria-label={`Use suggestion for ${song.title}`}
            onClick={() => onDone(apply((l) => replaceSong(l, song.id, replacementSong(song, video, now()))))}
          >
            Use this video
          </button>
        </div>
      )}
    </div>
  );
}
