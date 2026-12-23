import { useState } from 'react';
import { removeSongs, replaceSong, type LibraryData } from '../../core/libraryEdit';
import type { Song } from '../../core/model';
import { replacementSong } from '../../core/youtubeVideo';
import { ConfirmButton } from './Confirm';
import type { Apply } from './messages';
import { useStudioPorts } from './studioPorts';
import { VideoFinder } from './VideoFinder';

// Songs Stage found unplayable during a party. The host removes them or points them at a
// working video of the same song, keeping their tags and their place in every list.
export function BrokenSongs({ library, apply }: { library: LibraryData; apply: Apply }) {
  const broken = library.songs.filter((s) => s.status === 'broken');
  const [replacing, setReplacing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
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
