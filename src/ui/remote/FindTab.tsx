import { useMemo, useState } from 'react';
import { facets, filterSongs, groupByLetter, searchSongs, sortByTitle, type LibraryFilter } from '../../core/library';
import type { Room, Vocal } from '../../core/model';
import { useLibraryStore } from '../hooks/stores';
import { LinkAdder } from './LinkAdder';
import { SongRow } from './SongRow';
import { useAdding } from './useAdding';
import type { RoomActions } from './useRoomActions';

// Below this many results an A-Z index is more clutter than help.
const INDEX_FROM = 25;

export function FindTab({ room, uid, actions }: { room: Room; uid: string; actions: RoomActions }) {
  const songs = useLibraryStore((s) => s.songs);
  const lists = useLibraryStore((s) => s.lists);
  const status = useLibraryStore((s) => s.status);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>({});
  const { isAdded, add } = useAdding(room, uid, actions);

  const options = useMemo(() => facets(songs), [songs]);
  const results = useMemo(() => {
    const filtered = filterSongs(songs, filter, lists);
    const matching = new Set(searchSongs(filtered, query).map((s) => s.id));
    return sortByTitle(filtered.filter((s) => matching.has(s.id)));
  }, [songs, lists, filter, query]);
  const groups = useMemo(() => groupByLetter(results), [results]);

  const set = <K extends keyof LibraryFilter>(key: K, value: string) =>
    setFilter((f) => {
      const next = { ...f };
      if (value === '') delete next[key];
      else next[key] = value as LibraryFilter[K];
      return next;
    });

  if (status === 'loading' || status === 'idle') return <p className="muted">Loading songs…</p>;
  if (status === 'error') return <p role="alert">Could not load the song list.</p>;
  if (songs.length === 0) {
    return (
      <section>
        <p className="muted">The host has not added any songs yet.</p>
        <LinkAdder room={room} actions={actions} />
      </section>
    );
  }

  return (
    <section>
      <input
        type="search"
        aria-label="Search songs"
        placeholder="Search a song or singer"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <LinkAdder room={room} actions={actions} />
      <div className="filters">
        <Select label="Singer" value={filter.artist} onChange={(v) => set('artist', v)} options={options.artists.map((a) => a.label).sort((a, b) => a.localeCompare(b))} />
        <Select label="Country" value={filter.country} onChange={(v) => set('country', v)} options={options.countries.map((a) => a.key)} />
        <Select label="Language" value={filter.language} onChange={(v) => set('language', v)} options={options.languages.map((a) => a.key)} />
        <Select label="Genre" value={filter.genre} onChange={(v) => set('genre', v)} options={options.genres.map((a) => a.key)} />
        <Select label="Decade" value={filter.decade} onChange={(v) => set('decade', v)} options={options.decades.map((a) => a.key)} />
        <Select label="Voice" value={filter.vocal} onChange={(v) => set('vocal', v as Vocal)} options={options.vocals.map((a) => a.key)} />
        {lists.length > 0 && (
          <label>
            List
            <select value={filter.listId ?? ''} onChange={(e) => set('listId', e.target.value)}>
              <option value="">Any</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {results.length === 0 ? (
        <p className="muted">No songs match. Try fewer words or clear a filter.</p>
      ) : (
        <>
          <p className="muted count">{results.length} {results.length === 1 ? 'song' : 'songs'}, A to Z</p>
          <div className="letter-groups">
            {groups.map((g) => (
              <section key={g.letter} id={`letter-${g.letter === '#' ? 'num' : g.letter}`} className="letter-group">
                <h3 className="letter-head">{g.letter}</h3>
                <ul className="songs">
                  {g.songs.map((song) => (
                    <SongRow key={song.id} song={song} added={isAdded(song)} onAdd={() => void add(song)} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {results.length >= INDEX_FROM && <LetterIndex letters={groups.map((g) => g.letter)} />}
        </>
      )}
    </section>
  );
}

// The A-Z strip down the edge: tap a letter, or slide a finger along it, to jump there.
function LetterIndex({ letters }: { letters: string[] }) {
  const jump = (letter: string) =>
    document.getElementById(`letter-${letter === '#' ? 'num' : letter}`)?.scrollIntoView({ block: 'start' });
  const fromPoint = (x: number, y: number) => {
    const letter = document.elementFromPoint(x, y)?.getAttribute('data-letter');
    if (letter) jump(letter);
  };
  return (
    <nav
      className="letter-index"
      aria-label="Jump to letter"
      onPointerMove={(e) => e.buttons > 0 && fromPoint(e.clientX, e.clientY)}
    >
      {letters.map((l) => (
        <button key={l} data-letter={l} aria-label={`Jump to ${l === '#' ? 'numbers and other letters' : l}`} onClick={() => jump(l)}>
          {l}
        </button>
      ))}
    </nav>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: string | undefined; options: string[]; onChange: (v: string) => void }) {
  if (options.length === 0) return null;
  return (
    <label>
      {label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
