import { useMemo, useState } from 'react';
import { linked, updateArtist, type LibraryData } from '../../core/libraryEdit';
import type { Artist } from '../../core/model';
import type { Apply } from './messages';

// A singer's own details, changed once for all their songs.
export function EditSinger({ library, apply }: { library: LibraryData; apply: Apply }) {
  const [id, setId] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const singers = useMemo(() => {
    const { artists } = linked(library);
    return [...artists].sort((a, b) => a.name.localeCompare(b.name));
  }, [library]);
  const chosen = singers.find((a) => a.id === id);

  return (
    <details className="merge-singers">
      <summary>Edit singer</summary>
      <label>
        Singer to edit
        <select value={id} onChange={(e) => { setId(e.target.value); setNote(null); }}>
          <option value="">Choose a singer…</option>
          {singers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      {chosen && <SingerForm key={chosen.id} singer={chosen} apply={apply} onSaved={setNote} />}
      {note && <p role="status">{note}</p>}
    </details>
  );
}

function SingerForm({ singer, apply, onSaved }: { singer: Artist; apply: Apply; onSaved: (note: string | null) => void }) {
  const [name, setName] = useState(singer.name);
  const [aliases, setAliases] = useState((singer.aliases ?? []).join('\n'));
  const [country, setCountry] = useState(singer.country ?? '');
  const [image, setImage] = useState(singer.image ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = apply((l) => updateArtist(l, singer.id, { name, aliases: aliases.split('\n'), country, image }));
    setError(problem);
    onSaved(problem ? null : `Saved ${name.trim()}. Publish to share it with guests.`);
  };

  return (
    <form aria-label="Edit singer" className="edit-form" onSubmit={save}>
      <label>Singer name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Other names<textarea rows={3} placeholder="One per line" value={aliases} onChange={(e) => setAliases(e.target.value)} /></label>
      <label>Singer's country<input list="country-options" value={country} onChange={(e) => setCountry(e.target.value)} /></label>
      <label>Photo address<input type="url" placeholder="https://…" value={image} onChange={(e) => setImage(e.target.value)} /></label>
      {/^https:\/\//.test(image) && <img src={image} alt="" width={96} height={96} style={{ objectFit: 'cover' }} />}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button type="submit" className="primary">Save singer</button>
      </div>
    </form>
  );
}
