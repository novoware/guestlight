import { useMemo, useState } from 'react';
import { flagOf, initialsOf } from '../../core/countries';
import { creditsOf } from '../../core/artists';
import { facets, filterSongs, normalizeArtist, sortByTitle, type LibraryFilter } from '../../core/library';
import type { Room, Song, Vocal } from '../../core/model';
import { useLibraryStore } from '../hooks/stores';
import { SongRow } from './SongRow';
import { useAdding } from './useAdding';
import type { RoomActions } from './useRoomActions';

const VOICES: Record<Vocal, { label: string; icon: string }> = {
  male: { label: 'Male', icon: '👨‍🎤' },
  female: { label: 'Female', icon: '👩‍🎤' },
  duet: { label: 'Duet', icon: '👫' },
  group: { label: 'Group', icon: '👥' },
};

// null = "all" (that step was skipped); undefined = not chosen yet.
interface Path {
  country?: string | null;
  vocal?: Vocal | null;
  artist?: string | null;
}

// Country, then voice, then singer, then songs: big tiles all the way down. A step with nothing
// to choose from (the library has no countries yet, say) is skipped.
export function BrowseTab({ room, uid, actions }: { room: Room; uid: string; actions: RoomActions }) {
  const songs = useLibraryStore((s) => s.songs);
  const lists = useLibraryStore((s) => s.lists);
  const status = useLibraryStore((s) => s.status);
  const [path, setPath] = useState<Path>({});
  const { isAdded, add } = useAdding(room, uid, actions);

  const filter: LibraryFilter = {};
  if (path.country) filter.country = path.country;
  if (path.vocal) filter.vocal = path.vocal;
  if (path.artist) filter.artist = path.artist;
  const pool = useMemo(
    () => filterSongs(songs, { ...(path.country ? { country: path.country } : {}), ...(path.vocal ? { vocal: path.vocal } : {}) }, lists),
    [songs, lists, path.country, path.vocal],
  );
  const options = useMemo(() => facets(pool), [pool]);
  const imageOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of pool) {
      for (const a of creditsOf(s)) if (a.image && !map.has(normalizeArtist(a.name))) map.set(normalizeArtist(a.name), a.image);
    }
    return map;
  }, [pool]);

  if (status === 'loading' || status === 'idle') return <p className="muted">Loading songs…</p>;
  if (status === 'error') return <p role="alert">Could not load the song list.</p>;
  if (songs.length === 0) return <p className="muted">The host has not added any songs yet.</p>;

  const allOptions = facets(songs);
  // The step to show: the first one not chosen yet and with something to choose from.
  const step =
    path.country === undefined && allOptions.countries.length > 0
      ? 'country'
      : path.vocal === undefined && facets(filterSongs(songs, path.country ? { country: path.country } : {})).vocals.length > 0
        ? 'voice'
        : path.artist === undefined
          ? 'singer'
          : 'songs';

  const crumbs: { label: string; back: () => void }[] = [];
  if (path.country !== undefined && allOptions.countries.length > 0)
    crumbs.push({ label: path.country ? `${flagOf(path.country)} ${path.country}` : 'All countries', back: () => setPath({}) });
  if (path.vocal !== undefined)
    crumbs.push({ label: path.vocal ? `${VOICES[path.vocal].icon} ${VOICES[path.vocal].label}` : 'Any voice', back: () => setPath({ country: path.country }) });
  if (path.artist !== undefined)
    crumbs.push({ label: path.artist ? `🎤 ${path.artist}` : 'All singers', back: () => setPath({ country: path.country, vocal: path.vocal }) });

  return (
    <section className="browse">
      {crumbs.length > 0 && (
        <nav className="crumbs" aria-label="Your choices">
          <button onClick={() => setPath({})}>Start over</button>
          {crumbs.map((c) => (
            <button key={c.label} onClick={c.back}>{c.label}</button>
          ))}
        </nav>
      )}

      {step === 'country' && (
        <>
          <h2>Where is the singer from?</h2>
          <div className="tiles">
            <Tile icon="🌍" label="All countries" onClick={() => setPath({ country: null })} />
            {allOptions.countries.map((c) => (
              <Tile key={c.key} icon={flagOf(c.key)} label={c.label} count={c.count} onClick={() => setPath({ country: c.key })} />
            ))}
          </div>
        </>
      )}

      {step === 'voice' && (
        <>
          <h2>What kind of voice?</h2>
          <div className="tiles">
            <Tile icon="🎶" label="Any voice" onClick={() => setPath({ ...path, vocal: null })} />
            {options.vocals.map((v) => {
              const voice = VOICES[v.key as Vocal];
              return <Tile key={v.key} icon={voice.icon} label={voice.label} count={v.count} onClick={() => setPath({ ...path, vocal: v.key as Vocal })} />;
            })}
          </div>
        </>
      )}

      {step === 'singer' && (
        <>
          <h2>Pick a singer</h2>
          <div className="tiles">
            <Tile icon="🎤" label="All singers" onClick={() => setPath({ ...path, artist: null })} />
            {[...options.artists]
              .sort((a, b) => a.label.localeCompare(b.label))
              .map((a) => (
                <Tile
                  key={a.key}
                  photo={imageOf.get(a.key)}
                  initials={initialsOf(a.label)}
                  label={a.label}
                  count={a.count}
                  onClick={() => setPath({ ...path, artist: a.label })}
                />
              ))}
          </div>
        </>
      )}

      {step === 'songs' && <SongList songs={sortByTitle(filterSongs(songs, filter, lists))} isAdded={isAdded} add={add} />}
    </section>
  );
}

function SongList({ songs, isAdded, add }: { songs: Song[]; isAdded: (s: Song) => boolean; add: (s: Song) => Promise<void> }) {
  if (songs.length === 0) return <p className="muted">No songs here.</p>;
  return (
    <>
      <h2>Pick a song</h2>
      <ul className="songs with-thumbs">
        {songs.map((song) => (
          <SongRow key={song.id} song={song} thumbnail added={isAdded(song)} onAdd={() => void add(song)} />
        ))}
      </ul>
    </>
  );
}

function Tile({
  icon, photo, initials, label, count, onClick,
}: {
  icon?: string;
  photo?: string | undefined;
  initials?: string;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button className="tile" onClick={onClick} aria-label={count === undefined ? label : `${label}, ${count} ${count === 1 ? 'song' : 'songs'}`}>
      {icon !== undefined ? (
        <span className="tile-icon" aria-hidden="true">{icon}</span>
      ) : photo ? (
        <img className="tile-photo" src={photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" width="72" height="72" />
      ) : (
        <span className="tile-photo tile-initials" aria-hidden="true">{initials}</span>
      )}
      <span className="tile-label">{label}</span>
      {count !== undefined && <span className="tile-count">{count}</span>}
    </button>
  );
}
