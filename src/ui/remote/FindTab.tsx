import { useMemo, useState } from 'react';
import { facets, filterSongs, searchSongs, type LibraryFilter } from '../../core/library';
import type { Room, Song, Vocal } from '../../core/model';
import { useLibraryStore } from '../hooks/stores';
import type { RoomActions } from './useRoomActions';

const MAX_ROWS = 100;
const minutes = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

export function FindTab({ room, uid, actions }: { room: Room; uid: string; actions: RoomActions }) {
  const songs = useLibraryStore((s) => s.songs);
  const lists = useLibraryStore((s) => s.lists);
  const status = useLibraryStore((s) => s.status);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>({});
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());

  const options = useMemo(() => facets(songs), [songs]);
  const results = useMemo(() => {
    const filtered = filterSongs(songs, filter, lists);
    const matching = new Set(searchSongs(filtered, query).map((s) => s.id));
    return filtered.filter((s) => matching.has(s.id));
  }, [songs, lists, filter, query]);

  const mine = useMemo(() => new Set(room.queue.filter((i) => i.singerUid === uid).map((i) => i.songId)), [room.queue, uid]);

  // "Added" shows at once; the next room snapshot confirms it (or the message says why not).
  const add = async (song: Song) => {
    setAdding((s) => new Set(s).add(song.id));
    await actions.add(song);
    setAdding((s) => {
      const next = new Set(s);
      next.delete(song.id);
      return next;
    });
  };

  const set = <K extends keyof LibraryFilter>(key: K, value: string) =>
    setFilter((f) => {
      const next = { ...f };
      if (value === '') delete next[key];
      else next[key] = value as LibraryFilter[K];
      return next;
    });

  if (status === 'loading' || status === 'idle') return <p className="muted">Loading songs…</p>;
  if (status === 'error') return <p role="alert">Could not load the song list.</p>;
  if (songs.length === 0) return <p className="muted">The host has not added any songs yet.</p>;

  return (
    <section>
      <input
        type="search"
        aria-label="Search songs"
        placeholder="Search a song or singer"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="filters">
        <Select label="Singer" value={filter.artist} onChange={(v) => set('artist', v)} options={options.artists.map((a) => a.label)} />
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
        <ul className="songs">
          {results.slice(0, MAX_ROWS).map((song) => {
            const added = adding.has(song.id) || mine.has(song.id);
            return (
              <li key={song.id}>
                <div>
                  <strong>{song.title}</strong>
                  <span className="muted">{song.artist} · {song.language} · {minutes(song.durationSec)}</span>
                </div>
                <button
                  aria-label={added ? `${song.title} added` : `Add ${song.title}`}
                  disabled={added}
                  onClick={() => void add(song)}
                >
                  {added ? 'Added' : 'Add'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {results.length > MAX_ROWS && <p className="muted">Showing the first {MAX_ROWS}. Search to narrow it down.</p>}
    </section>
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
