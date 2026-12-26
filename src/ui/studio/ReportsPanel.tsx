import { useMemo, useState } from 'react';
import { findDuplicates, normalizeArtist } from '../../core/library';
import { mergeSingers, removeSongs, type LibraryData } from '../../core/libraryEdit';
import { languageCounts, sameSingers, thinSpots } from '../../core/reports';
import { ConfirmButton } from './Confirm';
import type { Apply } from './messages';
import { usePreview } from './Preview';
import { SingerPhotos } from './SingerPhotos';

export function ReportsPanel({
  uid, library, apply, onAsk,
}: {
  uid: string;
  library: LibraryData;
  apply: Apply;
  onAsk: (request: string) => void;
}) {
  const preview = usePreview();
  const [note, setNote] = useState<string | null>(null);
  const counts = useMemo(() => languageCounts(library.songs), [library.songs]);
  const singers = useMemo(() => sameSingers(library.songs), [library.songs]);
  const duplicates = useMemo(() => findDuplicates(library.songs), [library.songs]);

  if (library.songs.length === 0) return <p className="muted">The library is empty, so there is nothing to report yet.</p>;
  const spots = thinSpots(counts);

  return (
    <section className="reports">
      {note && <p role="alert">{note}</p>}

      <SingerPhotos uid={uid} library={library} apply={apply} />

      <h2>Gaps</h2>
      <table>
        <thead>
          <tr><th>Language</th><th>Songs</th><th>Male</th><th>Female</th><th>Duet</th><th>Group</th><th>Not set</th></tr>
        </thead>
        <tbody>
          {counts.map((c) => (
            <tr key={c.language}>
              <th scope="row">{c.language || 'Not set'}</th>
              <td>{c.total}</td><td>{c.male}</td><td>{c.female}</td><td>{c.duet}</td><td>{c.group}</td><td>{c.untagged}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul>
        {spots.map((spot) => (
          <li key={spot.text} className="row">
            <p>{spot.text}</p>
            <button aria-label={`Ask for ${spot.ask}`} onClick={() => onAsk(spot.ask)}>Ask the curator</button>
          </li>
        ))}
      </ul>

      <h2>Singers under two names</h2>
      {singers.length === 0 && <p className="muted">None found.</p>}
      <ul>
        {singers.map((names) => (
          <li key={names.join('|')} className="row">
            <p>{names.join(' and ')}</p>
            {names.map((name) => (
              <button
                key={name}
                onClick={() => setNote(apply((l) => mergeSingers(l, names.map(normalizeArtist), name)))}
              >
                Keep {name}
              </button>
            ))}
          </li>
        ))}
      </ul>

      <h2>Possible duplicates</h2>
      {duplicates.length === 0 && <p className="muted">None found.</p>}
      <ul>
        {duplicates.map((group) => (
          <li key={group[0]!.id}>
            <h3>{group[0]!.title} · {group[0]!.artist}</h3>
            <ul>
              {group.map((song) => (
                <li key={song.id} className={preview.videoId === song.id ? 'row previewing' : 'row'}>
                  <p>{song.title} · {song.artist} · {song.channel}{song.status === 'broken' && ' · Broken'}</p>
                  <button onClick={() => preview.show({ videoId: song.id, title: song.title, sub: song.artist })}>Preview</button>
                  <ConfirmButton
                    label="Remove this copy"
                    confirmLabel="Yes, remove"
                    onConfirm={() => setNote(apply((l) => removeSongs(l, [song.id])))}
                  />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
