import { useMemo, useState } from 'react';
import { COUNTRIES } from '../../core/countries';
import { findDuplicates, sortByTitle } from '../../core/library';
import { bulkEdit, mergeSingers, removeSongs, addToList, updateSong, type BulkEdit, type LibraryData } from '../../core/libraryEdit';
import type { Song, Vocal } from '../../core/model';
import { suggestTags } from '../../core/taxonomy';
import { BrokenSongs } from './BrokenSongs';
import { ConfirmButton } from './Confirm';
import type { Apply } from './messages';
import { searchAllSongs } from './search';


const VOCALS: Vocal[] = ['male', 'female', 'duet', 'group'];
const SHOW_AT_MOST = 200; // rows drawn at once; search narrows the rest

export function SongsPanel({ library, apply }: { library: LibraryData; apply: Apply }) {
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'all' | 'live' | 'broken'>('all');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const tags = useMemo(() => suggestTags(library.songs), [library.songs]);
  const rows = useMemo(
    () => sortByTitle(searchAllSongs(library.songs, query).filter((s) => show === 'all' || s.status === show)),
    [library.songs, query, show],
  );
  const duplicates = useMemo(() => findDuplicates(library.songs), [library.songs]);
  const chosen = [...selected].filter((id) => library.songs.some((s) => s.id === id));

  const run = (edit: (l: LibraryData) => ReturnType<typeof updateSong>) => setNote(apply(edit));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section>
      <datalist id="genre-options">{tags.genres.map((g) => <option key={g} value={g} />)}</datalist>
      <datalist id="language-options">{tags.languages.map((l) => <option key={l} value={l} />)}</datalist>
      <datalist id="country-options">{COUNTRIES.map((c) => <option key={c} value={c} />)}</datalist>

      <div className="studio-filters">
        <input aria-label="Search songs" placeholder="Search title, singer, genre…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label>
          Show
          <select value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
            <option value="all">All songs</option>
            <option value="live">Live</option>
            <option value="broken">Broken</option>
          </select>
        </label>
      </div>
      <p className="muted">
        {library.songs.length} {library.songs.length === 1 ? 'song' : 'songs'}
        {rows.length !== library.songs.length && `, ${rows.length} shown`}
        {duplicates.length > 0 && ` · ${duplicates.length} possible ${duplicates.length === 1 ? 'duplicate' : 'duplicates'}`}
      </p>
      {duplicates.length > 0 && (
        <details>
          <summary>Possible duplicates</summary>
          <ul>
            {duplicates.map((group) => (
              <li key={group[0]!.id}>{group[0]!.title} · {group[0]!.artist} ({group.length} copies)</li>
            ))}
          </ul>
        </details>
      )}

      <SingerMerge library={library} run={run} />

      <BrokenSongs library={library} apply={apply} />

      {chosen.length > 0 && (
        <BulkBar
          ids={chosen}
          library={library}
          run={run}
          clear={() => setSelected(new Set())}
          selectShown={() => setSelected(new Set(rows.map((r) => r.id)))}
          afterDelete={() => setSelected(new Set())}
        />
      )}
      {note && <p role="alert">{note}</p>}

      {library.songs.length === 0 ? (
        <p className="muted">The library is empty. Import songs on the Import / Export tab.</p>
      ) : (
        <ul className="studio-songs">
          {rows.slice(0, SHOW_AT_MOST).map((song) => (
            <li key={song.id} className={song.status === 'broken' ? 'broken' : undefined}>
              <input type="checkbox" aria-label={`Select ${song.title}`} checked={selected.has(song.id)} onChange={() => toggle(song.id)} />
              <div className="song-main">
                <h3>{song.title}</h3>
                <p className="muted">
                  {song.artist} · {song.language}
                  {song.genres.length > 0 && ` · ${song.genres.join(', ')}`}
                  {song.status === 'broken' && ' · Broken'}
                </p>
              </div>
              <button aria-label={`Edit ${song.title}`} onClick={() => setEditing(editing === song.id ? null : song.id)}>Edit</button>
              {editing === song.id && (
                <EditForm song={song} onDone={() => setEditing(null)} apply={apply} />
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length > SHOW_AT_MOST && <p className="muted">Showing the first {SHOW_AT_MOST}. Search to narrow the list.</p>}
    </section>
  );
}

function EditForm({ song, onDone, apply }: { song: Song; onDone: () => void; apply: Apply }) {
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [language, setLanguage] = useState(song.language);
  const [country, setCountry] = useState(song.country ?? '');
  const [genres, setGenres] = useState(song.genres.join(', '));
  const [decade, setDecade] = useState(song.decade ?? '');
  const [vocal, setVocal] = useState<Vocal | ''>(song.vocal ?? '');
  const [status, setStatus] = useState(song.status);
  const [error, setError] = useState<string | null>(null);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (decade.trim() && !/^\d{3}0s$/.test(decade.trim())) {
      setError('The decade looks like 1980s.');
      return;
    }
    const problem = apply((l) =>
      updateSong(l, song.id, {
        title, artist, language,
        country: country.trim() || null,
        genres: genres.split(','),
        decade: decade.trim() || null,
        vocal: vocal || null,
        status,
      }),
    );
    if (problem) setError(problem);
    else onDone();
  };

  return (
    <form aria-label="Edit song" className="edit-form" onSubmit={save}>
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Singer<input value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
      <label>Language<input list="language-options" value={language} onChange={(e) => setLanguage(e.target.value)} /></label>
      <label>Country<input list="country-options" value={country} onChange={(e) => setCountry(e.target.value)} /></label>
      <label>Genres<input list="genre-options" value={genres} onChange={(e) => setGenres(e.target.value)} /></label>
      <label>Decade<input placeholder="1980s" value={decade} onChange={(e) => setDecade(e.target.value)} /></label>
      <label>
        Voice
        <select value={vocal} onChange={(e) => setVocal(e.target.value as Vocal | '')}>
          <option value="">Not set</option>
          {VOCALS.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </label>
      <label>
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value as Song['status'])}>
          <option value="live">live</option>
          <option value="broken">broken</option>
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button type="submit" className="primary">Save</button>
        <button type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function BulkBar({
  ids, library, run, clear, selectShown, afterDelete,
}: {
  ids: string[];
  library: LibraryData;
  run: (edit: (l: LibraryData) => ReturnType<typeof updateSong>) => void;
  clear: () => void;
  selectShown: () => void;
  afterDelete: () => void;
}) {
  const [language, setLanguage] = useState('');
  const [addGenre, setAddGenre] = useState('');
  const [removeGenre, setRemoveGenre] = useState('');
  const [vocal, setVocal] = useState<Vocal | ''>('');
  const [listId, setListId] = useState('');
  const edit = (change: BulkEdit) => run((l) => bulkEdit(l, ids, change));

  return (
    <div className="bulk-bar" role="group" aria-label="Selected songs">
      <strong>{ids.length} selected</strong>
      <button onClick={selectShown}>Select all shown</button>
      <button onClick={clear}>Clear selection</button>

      <div className="row">
        <input aria-label="Language for selected" list="language-options" placeholder="Language" value={language} onChange={(e) => setLanguage(e.target.value)} />
        <button disabled={!language.trim()} onClick={() => { edit({ language }); setLanguage(''); }}>Set language</button>
      </div>
      <div className="row">
        <input aria-label="Genre to add" list="genre-options" placeholder="Genre" value={addGenre} onChange={(e) => setAddGenre(e.target.value)} />
        <button disabled={!addGenre.trim()} onClick={() => { edit({ addGenres: [addGenre] }); setAddGenre(''); }}>Add genre</button>
      </div>
      <div className="row">
        <input aria-label="Genre to remove" list="genre-options" placeholder="Genre" value={removeGenre} onChange={(e) => setRemoveGenre(e.target.value)} />
        <button disabled={!removeGenre.trim()} onClick={() => { edit({ removeGenres: [removeGenre] }); setRemoveGenre(''); }}>Remove genre</button>
      </div>
      <div className="row">
        <select aria-label="Voice for selected" value={vocal} onChange={(e) => setVocal(e.target.value as Vocal | '')}>
          <option value="">Voice…</option>
          {VOCALS.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <button disabled={!vocal} onClick={() => { edit({ vocal: vocal || null }); setVocal(''); }}>Set voice</button>
      </div>
      <div className="row">
        <button onClick={() => edit({ status: 'broken' })}>Mark broken</button>
        <button onClick={() => edit({ status: 'live' })}>Mark live</button>
      </div>
      {library.lists.length > 0 && (
        <div className="row">
          <select aria-label="List to add to" value={listId} onChange={(e) => setListId(e.target.value)}>
            <option value="">List…</option>
            {library.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <button disabled={!listId} onClick={() => run((l) => addToList(l, listId, ids))}>Add to list</button>
        </div>
      )}
      <ConfirmButton
        label="Delete…"
        confirmLabel={`Delete ${ids.length} ${ids.length === 1 ? 'song' : 'songs'}`}
        cancelLabel="Keep them"
        onConfirm={() => { run((l) => removeSongs(l, ids)); afterDelete(); }}
      />
    </div>
  );
}

// Files several spellings of a singer ("Beatles", "The Beatles") under one name.
function SingerMerge({ library, run }: { library: LibraryData; run: (edit: (l: LibraryData) => ReturnType<typeof updateSong>) => void }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [name, setName] = useState('');
  const singers = useMemo(() => {
    const byName = new Map<string, { artist: string; key: string; count: number }>();
    for (const s of library.songs) {
      const entry = byName.get(s.artist) ?? { artist: s.artist, key: s.artistKey, count: 0 };
      entry.count++;
      byName.set(s.artist, entry);
    }
    return [...byName.values()].sort((a, b) => a.artist.localeCompare(b.artist));
  }, [library.songs]);

  const toggle = (artist: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(artist)) next.add(artist);
      if (!name && next.size === 1) setName([...next][0]!);
      return next;
    });
  const keys = singers.filter((s) => picked.has(s.artist)).map((s) => s.key);

  return (
    <details className="merge-singers">
      <summary>Merge singers</summary>
      <p className="muted">Tick every spelling of the same singer, give the name to keep, and merge.</p>
      <div className="singer-list">
        {singers.map((s) => (
          <label key={s.artist}>
            <input type="checkbox" aria-label={`Singer ${s.artist}`} checked={picked.has(s.artist)} onChange={() => toggle(s.artist)} />
            {s.artist} ({s.count})
          </label>
        ))}
      </div>
      <div className="row">
        <input aria-label="Merged name" placeholder="Name to keep" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          disabled={picked.size < 2 || !name.trim()}
          onClick={() => {
            run((l) => mergeSingers(l, keys, name));
            setPicked(new Set());
            setName('');
          }}
        >
          Merge
        </button>
      </div>
    </details>
  );
}
