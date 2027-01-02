import { useMemo, useState } from 'react';
import { COUNTRIES } from '../../core/countries';
import { creditsOf, findArtist } from '../../core/artists';
import { normalizeArtist, singerProfile } from '../../core/library';
import type { LibraryData } from '../../core/libraryEdit';
import type { Vocal } from '../../core/model';
import { canonicalTag, suggestTags } from '../../core/taxonomy';

export const VOCALS: Vocal[] = ['male', 'female', 'duet', 'group'];

// The details of one song, as the host edits them. Genres are a list; the rest are text.
export interface SongValues {
  title: string;
  artist: string;
  more?: string[]; // the other singers of a duet; left out where only one can be chosen
  language: string;
  country: string;
  genres: string[];
  decade: string;
  vocal: Vocal | '';
}

// 1940s to 2020s, plus a decade the song already has if it falls outside.
const DECADES = Array.from({ length: 9 }, (_, i) => `${1940 + i * 10}s`);
const NEW = '__new__';

const sorted = (values: Iterable<string>) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

// The spelling the library already uses for a typed value, so "queen" selects "Queen".
export function knownSinger(library: LibraryData, name: string): string {
  const key = normalizeArtist(name);
  return key ? (findArtist(library.songs.flatMap(creditsOf), name)?.name ?? name) : name;
}

// One value chosen from a drop-down of what the library already has. "New…" opens a text box
// for something that is not in the list yet. A value that is not in the list starts in the box.
function ChoiceField({
  label, newLabel, value, options, emptyLabel, onChange,
}: {
  label: string;
  newLabel: string;
  value: string;
  options: string[];
  emptyLabel: string;
  onChange: (value: string) => void;
}) {
  const [typing, setTyping] = useState(value !== '' && !options.includes(value));
  const choices = options.includes(value) || value === '' ? options : [...options, value];
  return (
    <div className="choice">
      <label>
        {label}
        <select
          value={typing ? NEW : value}
          onChange={(e) => {
            if (e.target.value === NEW) {
              setTyping(true);
              onChange('');
            } else {
              setTyping(false);
              onChange(e.target.value);
            }
          }}
        >
          <option value="">{emptyLabel}</option>
          {choices.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value={NEW}>New…</option>
        </select>
      </label>
      {typing && <input aria-label={newLabel} value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

// Several genres: the chosen ones as removable chips, a drop-down to add another, and "New…".
function GenrePicker({ genres, options, onChange }: { genres: string[]; options: string[]; onChange: (genres: string[]) => void }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const add = (genre: string) => {
    const tag = canonicalTag(genre, options);
    if (tag && !genres.some((g) => g.toLowerCase() === tag.toLowerCase())) onChange([...genres, tag]);
  };
  return (
    <div className="choice genre-picker wide" role="group" aria-label="Genres">
      <span className="label-text">Genres</span>
      {genres.length > 0 && (
        <ul className="chips">
          {genres.map((g) => (
            <li key={g}>
              {g}
              <button type="button" aria-label={`Remove genre ${g}`} onClick={() => onChange(genres.filter((x) => x !== g))}>×</button>
            </li>
          ))}
        </ul>
      )}
        <select
          aria-label="Add a genre"
          value=""
          onChange={(e) => {
            if (e.target.value === NEW) setTyping(true);
            else if (e.target.value) add(e.target.value);
          }}
        >
          <option value="">Add a genre…</option>
          {options.filter((o) => !genres.includes(o)).map((o) => <option key={o} value={o}>{o}</option>)}
          <option value={NEW}>New…</option>
        </select>
      {typing && (
        <div className="row">
          <input
            aria-label="New genre"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add(text);
                setText('');
              }
            }}
          />
          <button type="button" onClick={() => { add(text); setText(''); setTyping(false); }}>Add genre</button>
        </div>
      )}
    </div>
  );
}

// The fields for one song, shared by "Add a song" and "Edit song" so they always match. Every
// tag is a drop-down of what the library already uses, like the filters on Remote's Find tab,
// and every singer already in the library can be picked.
export function SongFields({ library, values, onChange }: { library: LibraryData; values: SongValues; onChange: (values: SongValues) => void }) {
  const tags = useMemo(() => suggestTags(library.songs), [library.songs]);
  const singers = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const a of library.songs.flatMap(creditsOf)) {
      if (!byKey.has(normalizeArtist(a.name))) byKey.set(normalizeArtist(a.name), a.name);
    }
    return sorted(byKey.values());
  }, [library.songs]);
  const countries = useMemo(() => sorted([...COUNTRIES, ...library.songs.flatMap((s) => (s.country ? [s.country] : []))]), [library.songs]);
  const decades = values.decade && !DECADES.includes(values.decade) ? [...DECADES, values.decade].sort() : DECADES;
  const set = (change: Partial<SongValues>) => onChange({ ...values, ...change });

  // Choosing a singer already in the library brings their country and voice along, for any
  // that are not set yet. The same singer has the same voice.
  const chooseSinger = (artist: string) => {
    const known = singerProfile(library.songs, artist);
    set({ artist, country: values.country || known.country || '', vocal: values.vocal || known.vocal || '' });
  };

  return (
    <>
      <label className="wide">Title<input value={values.title} onChange={(e) => set({ title: e.target.value })} /></label>
      {/* The singers are one group, stacked, so a duet reads as a list of who sings. */}
      <div className="singers wide" role="group" aria-label="Singers">
      <ChoiceField label="Singer" newLabel="New singer name" value={values.artist} options={singers} emptyLabel="Choose a singer…" onChange={chooseSinger} />
      {values.more?.map((singer, i) => (
        // Keyed by the count too, so a box for typing a name does not stay with the wrong singer.
        <div key={`${values.more!.length}-${i}`} className="extra-singer">
          <ChoiceField
            label={`Singer ${i + 2}`} newLabel={`New singer ${i + 2} name`} value={singer} options={singers} emptyLabel="Choose a singer…"
            onChange={(name) => set({ more: values.more!.map((m, n) => (n === i ? name : m)) })}
          />
          <button type="button" aria-label={`Remove singer ${i + 2}`} onClick={() => set({ more: values.more!.filter((_, n) => n !== i) })}>×</button>
        </div>
      ))}
      {values.more && (
        <button type="button" className="add-singer" onClick={() => set({ more: [...values.more!, ''] })}>
          <span aria-hidden="true">+ </span>Add another singer
        </button>
      )}
      </div>
      <ChoiceField label="Language" newLabel="New language" value={values.language} options={tags.languages} emptyLabel="Choose a language…" onChange={(language) => set({ language })} />
      <ChoiceField label="Country" newLabel="New country" value={values.country} options={countries} emptyLabel="Not set" onChange={(country) => set({ country })} />
      <label>
        Decade
        <select value={values.decade} onChange={(e) => set({ decade: e.target.value })}>
          <option value="">Not set</option>
          {decades.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
      <label>
        Voice
        <select value={values.vocal} onChange={(e) => set({ vocal: e.target.value as Vocal | '' })}>
          <option value="">Not set</option>
          {VOCALS.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </label>
      <GenrePicker genres={values.genres} options={tags.genres} onChange={(genres) => set({ genres })} />
    </>
  );
}
