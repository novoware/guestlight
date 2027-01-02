import { useState } from 'react';
import {
  addToList, createList, deleteList, moveInList, removeFromList, renameList,
  type EditResult, type LibraryData,
} from '../../core/libraryEdit';
import type { SongList } from '../../core/model';
import { ConfirmButton } from '../Confirm';
import { searchAllSongs } from './search';
import { useStudioPorts } from './studioPorts';

type Apply = (edit: (library: LibraryData) => EditResult) => string | null;

export function ListsPanel({ library, apply }: { library: LibraryData; apply: Apply }) {
  const { newId } = useStudioPorts();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  return (
    <section>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const problem = apply((l) => createList(l, name, newId()));
          setError(problem);
          if (!problem) setName('');
        }}
      >
        <input aria-label="New list name" placeholder="New list name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Create list</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {library.lists.length === 0 && <p className="muted">No lists yet. A list groups songs, like "Duets" or "Sing-alongs", for guests to browse.</p>}
      {library.lists.map((list) => (
        <ListCard key={list.id} list={list} library={library} apply={apply} />
      ))}
    </section>
  );
}

function ListCard({ list, library, apply }: { list: SongList; library: LibraryData; apply: Apply }) {
  const [rename, setRename] = useState(list.name);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const byId = new Map(library.songs.map((s) => [s.id, s]));
  const run = (edit: (l: LibraryData) => EditResult) => setError(apply(edit));
  const matches = query.trim()
    ? searchAllSongs(library.songs, query).filter((s) => !list.songIds.includes(s.id)).slice(0, 8)
    : [];

  return (
    <section className="list-card" aria-label={list.name}>
      <h3>{list.name}</h3>
      <p className="muted">{list.songIds.length} {list.songIds.length === 1 ? 'song' : 'songs'}</p>
      <div className="row">
        <input aria-label={`Name of ${list.name}`} value={rename} onChange={(e) => setRename(e.target.value)} />
        <button onClick={() => run((l) => renameList(l, list.id, rename))}>Rename</button>
        <ConfirmButton label="Delete list" confirmLabel={`Yes, delete ${list.name}`} onConfirm={() => run((l) => deleteList(l, list.id))} />
      </div>
      {error && <p role="alert">{error}</p>}
      <ul className="studio-list-songs">
        {list.songIds.map((id) => {
          const song = byId.get(id);
          if (!song) return null;
          return (
            <li key={id}>
              <span>{song.title} <span className="muted">· {song.artist}</span></span>
              <button aria-label={`Move ${song.title} up`} onClick={() => run((l) => moveInList(l, list.id, id, -1))}>▲</button>
              <button aria-label={`Move ${song.title} down`} onClick={() => run((l) => moveInList(l, list.id, id, 1))}>▼</button>
              <button aria-label={`Remove ${song.title} from list`} onClick={() => run((l) => removeFromList(l, list.id, [id]))}>Remove</button>
            </li>
          );
        })}
      </ul>
      <input aria-label={`Find songs to add to ${list.name}`} placeholder="Find songs to add…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {matches.length > 0 && (
        <ul className="studio-list-songs">
          {matches.map((song) => (
            <li key={song.id}>
              <span>{song.title} <span className="muted">· {song.artist}</span></span>
              <button aria-label={`Add ${song.title}`} onClick={() => run((l) => addToList(l, list.id, [song.id]))}>Add</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
