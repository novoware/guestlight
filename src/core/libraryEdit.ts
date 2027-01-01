// Studio's editing operations on a library, as pure functions: each takes the library and gives
// back a new one, or says why it refused. Nothing here saves anything; the host reviews the
// changes and publishes them (the LibraryWriter port).

import { findArtist, joinNames, linkArtists, newArtistId, storedSong } from './artists';
import { findExisting, normalizeArtist } from './library';
import { stableJson } from './libraryChunks';
import type { Artist, Song, SongList, Vocal } from './model';
import { canonicalTag, canonicalTags, suggestTags } from './taxonomy';

export interface LibraryData {
  songs: Song[];
  artists?: Artist[]; // absent: the songs still name their singers themselves
  lists: SongList[];
}

export type EditError =
  | 'empty-title'
  | 'empty-artist'
  | 'not-found'
  | 'nothing-selected'
  | 'empty-name'
  | 'duplicate-name'
  | 'list-not-found'
  | 'bad-address'
  | 'singer-exists';

export type EditResult = { ok: true; library: LibraryData } | { ok: false; error: EditError };
export type AddResult = EditResult | { ok: false; error: 'duplicate'; existingId: string };

const fail = (error: EditError): EditResult => ({ ok: false, error });
const done = (library: LibraryData): EditResult => ({ ok: true, library: linked(library) });

// The library with every song joined to its singers' records. Every edit returns one of these.
export function linked<T extends LibraryData>(library: T): T & { artists: Artist[] } {
  return { ...library, ...linkArtists(library.songs, library.artists) };
}

// ---- songs -----------------------------------------------------------------------------

// What can be changed on one song. null removes an optional field.
export interface SongEdit {
  title?: string;
  artist?: string;
  artists?: string[]; // a song with more than one singer
  language?: string;
  country?: string | null;
  artistImage?: string | null;
  genres?: string[];
  decade?: string | null;
  vocal?: Vocal | null;
  status?: 'live' | 'broken';
}

// What can be changed on many songs at once. Genres are added or removed, never replaced, so a
// bulk edit cannot wipe tags the host did not mean to touch.
export interface BulkEdit {
  language?: string;
  country?: string | null;
  decade?: string | null;
  vocal?: Vocal | null;
  status?: 'live' | 'broken';
  addGenres?: string[];
  removeGenres?: string[];
}

// Sets an optional field, or removes the key when given null or an empty string. undefined means
// "leave it alone". Firestore refuses undefined values, so a cleared field must not leave a key.
function setOptional(song: Song, key: 'decade' | 'vocal', value: string | null | undefined): Song {
  if (value === undefined) return song;
  const next: Record<string, unknown> = { ...song };
  const text = value === null ? '' : value.trim();
  if (text === '') delete next[key];
  else next[key] = text;
  return next as unknown as Song;
}

// Tidies the tags. A song whose singer text no longer matches its records is detached from
// them, so that it is joined again by name.
function tidy(song: Song, library: LibraryData): Song {
  const { genres: knownGenres, languages: knownLanguages } = suggestTags(library.songs);
  let next: Song = {
    ...song,
    title: song.title.trim(),
    artist: song.artist.trim(),
    language: canonicalTag(song.language, knownLanguages),
    genres: canonicalTags(song.genres, knownGenres),
  };
  const records = next.artistIds?.map((id) => library.artists?.find((a) => a.id === id));
  const matches = records?.length && records.every(Boolean) && next.artist === (next.credit ?? joinNames(records as Artist[]));
  if (!matches) {
    const { artistIds: _ids, credits: _credits, credit: _credit, ...rest } = next;
    next = { ...rest, artistKey: normalizeArtist(next.artist) };
  }
  return next;
}

const check = (song: Song): EditError | null => (!song.title.trim() ? 'empty-title' : !song.artist.trim() ? 'empty-artist' : null);

// Changes the records of the given singers. null or '' removes a field.
function editArtists(
  library: LibraryData,
  ids: ReadonlySet<string>,
  change: { country?: string | null; image?: string | null },
): LibraryData {
  const artists = (library.artists ?? []).map((a) => {
    if (!ids.has(a.id)) return a;
    const next: Artist = { ...a };
    for (const field of ['country', 'image'] as const) {
      const value = change[field];
      if (value === undefined) continue;
      const text = value?.trim() ?? '';
      if (text) next[field] = text;
      else delete next[field];
    }
    return next;
  });
  return linked({ ...library, artists });
}

export function setSingerPhoto(library: LibraryData, artistKey: string, address: string): EditResult {
  const image = address.trim();
  if (!/^https:\/\/\S+$/.test(image)) return fail('bad-address');
  const current = linked(library);
  const ids = new Set(current.artists.filter((a) => normalizeArtist(a.name) === artistKey).map((a) => a.id));
  if (ids.size === 0) return fail('not-found');
  return done(editArtists(current, ids, { image }));
}

// Puts a new or changed song among the others, joined to its singer's record. A country given
// with it is the host's word on where the singer is from.
function place(library: LibraryData, song: Song, songs: (added: Song) => Song[]): LibraryData {
  const joined = linked({ ...library, songs: songs(song) });
  const placed = joined.songs.find((s) => s.id === song.id)!;
  if (!song.country || song.artistIds || placed.country === song.country) return joined;
  return editArtists(joined, new Set(placed.artistIds!.slice(0, 1)), { country: song.country });
}

// Saves other names on a singer's record, leaving out any that belong to another singer, and
// takes the ones saved off the song that brought them.
function nameSinger(library: LibraryData, songId: string, names: readonly string[]): LibraryData {
  const current = linked(library);
  const id = current.songs.find((s) => s.id === songId)!.artistIds![0]!;
  const record = current.artists.find((a) => a.id === id)!;
  const others = current.artists.filter((a) => a.id !== id);
  const mine = names.map((n) => n.trim()).filter((n) => n && !findArtist(others, n));
  const aliases = [...new Set([...(record.aliases ?? []), ...mine])].filter((n) => n.toLowerCase() !== record.name.toLowerCase());
  if (!aliases.length) return current;
  const saved = new Set(mine.map((n) => n.toLowerCase()));
  return linked({
    ...current,
    artists: current.artists.map((a) => (a.id === id ? { ...a, aliases } : a)),
    songs: current.songs.map((s) => {
      if (s.id !== songId || !s.aliases) return s;
      const { aliases: all, ...rest } = s;
      const titles = all!.filter((n) => !saved.has(n.toLowerCase()));
      return titles.length ? { ...rest, aliases: titles } : rest;
    }),
  });
}

// `singerNames` are other names the singer goes by. `otherSingers` are the rest of a duet.
export function addSong(
  library: LibraryData,
  song: Song,
  singerNames: readonly string[] = [],
  otherSingers: readonly string[] = [],
): AddResult {
  const current = linked(library);
  const tidied = tidy(song, current);
  const problem = check(tidied);
  if (problem) return fail(problem);
  const record = findArtist(current.artists, tidied.artist);
  const existing = findExisting(current.songs, { ...tidied, artist: record?.name ?? tidied.artist });
  if (existing) return { ok: false, error: 'duplicate', existingId: existing.id };
  const placed = place(current, tidied, (added) => [...current.songs, added]);
  const named = singerNames.length ? nameSinger(placed, tidied.id, singerNames) : placed;
  const others = otherSingers.filter((n) => n.trim());
  return others.length ? updateSong(named, tidied.id, { artists: [tidied.artist, ...others] }) : done(named);
}

// Swaps a song for another video of the same song (the broken-song fix). The new song takes the
// old one's place in the library and in every list. It may repeat the old song's title and
// singer, but not another song already in the library.
export function replaceSong(library: LibraryData, oldId: string, replacement: Song): AddResult {
  const current = linked(library);
  if (!current.songs.some((s) => s.id === oldId)) return fail('not-found');
  const others = current.songs.filter((s) => s.id !== oldId);
  const tidied = tidy(replacement, current);
  const problem = check(tidied);
  if (problem) return fail(problem);
  const existing = findExisting(others, tidied);
  if (existing) return { ok: false, error: 'duplicate', existingId: existing.id };
  return done({
    ...place(current, tidied, (added) => current.songs.map((s) => (s.id === oldId ? added : s))),
    lists: current.lists.map((l) => {
      if (!l.songIds.includes(oldId)) return l;
      const ids = l.songIds.map((id) => (id === oldId ? tidied.id : id));
      return { ...l, songIds: ids.filter((id, i) => ids.indexOf(id) === i) };
    }),
  });
}

function applyEdit(song: Song, edit: SongEdit): Song {
  let next: Song = { ...song };
  if (edit.title !== undefined) next.title = edit.title;
  if (edit.artist !== undefined) next.artist = edit.artist;
  if (edit.language !== undefined) next.language = edit.language;
  if (edit.genres !== undefined) next.genres = edit.genres;
  if (edit.status !== undefined) next.status = edit.status;
  next = setOptional(next, 'decade', edit.decade);
  next = setOptional(next, 'vocal', edit.vocal);
  return next;
}

// Points a song at several singers by name, adding records for the new ones.
function withSingers(library: LibraryData & { artists: Artist[] }, song: Song, names: readonly string[]) {
  const artists = [...library.artists];
  const ids = names.map((n) => n.trim()).filter(Boolean).map((name) => {
    let artist = findArtist(artists, name);
    if (!artist) {
      artist = { id: newArtistId(artists, name), name };
      artists.push(artist);
    }
    return artist.id;
  });
  const { credit: _credit, credits: _credits, ...rest } = song;
  const artistIds = [...new Set(ids)];
  const artist = joinNames(artistIds.map((id) => artists.find((a) => a.id === id)!));
  return { library: { ...library, artists }, song: { ...rest, artistIds, artist } };
}

// A new spelling of a singer only this song has renames their record. With more songs, the
// record keeps its name.
function respell(library: LibraryData & { artists: Artist[] }, songId: string, name: string): Artist[] {
  const record = findArtist(library.artists, name);
  const shared = library.songs.some((s) => s.id !== songId && s.artistIds?.includes(record?.id ?? ''));
  if (!record || shared || normalizeArtist(record.name) !== normalizeArtist(name)) return library.artists;
  return library.artists.map((a) => (a.id === record.id ? { ...a, name: name.trim() } : a));
}

export function updateSong(library: LibraryData, id: string, edit: SongEdit): EditResult {
  let current = linked(library);
  const song = current.songs.find((s) => s.id === id);
  if (!song) return fail('not-found');

  let edited = applyEdit(song, edit);
  if (edit.artists) ({ library: current, song: edited } = withSingers(current, edited, edit.artists));
  else if (edit.artist !== undefined && edit.artist.trim() !== song.artist && edit.artist.trim()) {
    current = { ...current, artists: respell(current, id, edit.artist) };
  }

  let next = tidy(edited, current);
  // A photo belongs to the singer, not the song.
  if (!next.artistIds && next.artistKey !== song.artistKey) {
    const { artistImage: _old, ...rest } = next;
    next = rest;
  }
  const problem = check(next);
  if (problem) return fail(problem);

  let result: LibraryData = linked({ ...current, songs: current.songs.map((s) => (s.id === id ? next : s)) });
  // Country and photo are the singer's. A value the form only carried over is not a change.
  const country = edit.country === undefined || (edit.country?.trim() ?? '') === (song.country ?? '') ? undefined : edit.country;
  const first = result.songs.find((s) => s.id === id)!.artistIds!.slice(0, 1);
  if (country !== undefined || edit.artistImage !== undefined) {
    result = editArtists(result, new Set(first), { country, image: edit.artistImage });
  }
  return done(result);
}

export function bulkEdit(library: LibraryData, ids: readonly string[], edit: BulkEdit): EditResult {
  if (ids.length === 0) return fail('nothing-selected');
  const current = linked(library);
  const byId = new Map(current.songs.map((s) => [s.id, s]));
  if (ids.some((id) => !byId.has(id))) return fail('not-found');
  const { addGenres = [], removeGenres = [], country, ...fields } = edit;
  const remove = new Set(removeGenres.map((g) => g.trim().toLowerCase()));
  const changed = new Map<string, Song>();
  for (const id of new Set(ids)) {
    const song = byId.get(id)!;
    const edited = applyEdit(song, fields);
    edited.genres = [...edited.genres.filter((g) => !remove.has(g.toLowerCase())), ...addGenres];
    changed.set(id, tidy(edited, current));
  }
  const result: LibraryData = { ...current, songs: current.songs.map((s) => changed.get(s.id) ?? s) };
  if (country === undefined) return done(result);
  const singers = new Set([...changed.keys()].flatMap((id) => byId.get(id)!.artistIds!.slice(0, 1)));
  return done(editArtists(result, singers, { country }));
}

export function removeSongs(library: LibraryData, ids: readonly string[]): EditResult {
  if (ids.length === 0) return fail('nothing-selected');
  const gone = new Set(ids);
  return done({
    ...library,
    songs: library.songs.filter((s) => !gone.has(s.id)),
    lists: library.lists.map((l) => ({ ...l, songIds: l.songIds.filter((id) => !gone.has(id)) })),
  });
}

export interface ArtistEdit {
  name: string;
  aliases: string[];
  country: string; // '' clears it
  image: string; // '' clears it
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Changes a singer's record, which changes it on all their songs. A new name keeps the old one
// as an alias, unless only capitals or accents differ.
export function updateArtist(library: LibraryData, id: string, edit: ArtistEdit): EditResult {
  const current = linked(library);
  const record = current.artists.find((a) => a.id === id);
  if (!record) return fail('not-found');
  const name = edit.name.trim();
  if (!name) return fail('empty-artist');
  const image = edit.image.trim();
  if (image && !/^https:\/\/\S+$/.test(image)) return fail('bad-address');

  const renamed = normalizeArtist(name) !== normalizeArtist(record.name);
  const names = [...edit.aliases, ...(renamed ? [record.name] : [])].map((n) => n.trim()).filter(Boolean);
  const aliases = [...new Set(names)].filter((n) => n.toLowerCase() !== name.toLowerCase());

  // Only names new to this singer are checked, so an old clash does not block other changes.
  const had = new Set([record.name, ...(record.aliases ?? [])].map((n) => n.toLowerCase()));
  const others = current.artists.filter((a) => a.id !== id);
  if ([name, ...aliases].some((n) => !had.has(n.toLowerCase()) && findArtist(others, n))) return fail('singer-exists');

  const country = edit.country.trim();
  const next: Artist = { id, name, ...(aliases.length ? { aliases } : {}), ...(country ? { country } : {}), ...(image ? { image } : {}) };
  return done({
    ...current,
    artists: current.artists.map((a) => (a.id === id ? next : a)),
    songs: current.songs.map((s) =>
      s.credit && s.artistIds!.includes(id)
        ? { ...s, credit: s.credit.replace(new RegExp(escaped(record.name), 'i'), () => name) }
        : s,
    ),
  });
}

// Makes one record of the singers with the given keys (for "Beatles" and "The Fab Four"). The
// other names are kept as the singer's aliases, so guests still find the songs by them.
export function mergeSingers(library: LibraryData, artistKeys: readonly string[], name: string): EditResult {
  const artist = name.trim();
  if (!artist) return fail('empty-artist');
  const current = linked(library);
  const keys = new Set(artistKeys);
  const picked = current.artists.filter((a) => keys.has(normalizeArtist(a.name)));
  if (picked.length === 0) return fail('not-found');

  // A singer already going by the new name joins the merge; their record is the one kept.
  const named = current.artists.filter((a) => normalizeArtist(a.name) === normalizeArtist(artist));
  const merged = [...new Set([...named, ...picked])];
  const names = merged.flatMap((a) => [a.name, ...(a.aliases ?? [])]);
  const aliases = [...new Set(names)].filter((n) => n.toLowerCase() !== artist.toLowerCase());
  const country = merged.find((a) => a.country)?.country;
  const image = merged.find((a) => a.image)?.image;
  const keep: Artist = {
    id: merged[0]!.id,
    name: artist,
    ...(aliases.length ? { aliases } : {}),
    ...(country ? { country } : {}),
    ...(image ? { image } : {}),
  };

  const gone = new Set(merged.map((a) => a.id));
  return done({
    ...current,
    artists: current.artists.flatMap((a) => (a.id === keep.id ? [keep] : gone.has(a.id) ? [] : [a])),
    songs: current.songs.map((s) => {
      if (!s.artistIds!.some((id) => gone.has(id))) return s;
      const { credit: _credit, ...rest } = s;
      return { ...rest, artistIds: [...new Set(s.artistIds!.map((id) => (gone.has(id) ? keep.id : id)))] };
    }),
  });
}

// ---- lists -----------------------------------------------------------------------------

const withLists = (library: LibraryData, lists: SongList[]): EditResult => done({ ...library, lists });

export function createList(library: LibraryData, name: string, id: string): EditResult {
  const clean = name.trim();
  if (!clean) return fail('empty-name');
  if (library.lists.some((l) => l.name.toLowerCase() === clean.toLowerCase())) return fail('duplicate-name');
  return withLists(library, [...library.lists, { id, name: clean, songIds: [] }]);
}

export function renameList(library: LibraryData, id: string, name: string): EditResult {
  if (!library.lists.some((l) => l.id === id)) return fail('list-not-found');
  const clean = name.trim();
  if (!clean) return fail('empty-name');
  if (library.lists.some((l) => l.id !== id && l.name.toLowerCase() === clean.toLowerCase())) return fail('duplicate-name');
  return withLists(library, library.lists.map((l) => (l.id === id ? { ...l, name: clean } : l)));
}

export function deleteList(library: LibraryData, id: string): EditResult {
  if (!library.lists.some((l) => l.id === id)) return fail('list-not-found');
  return withLists(library, library.lists.filter((l) => l.id !== id));
}

export function addToList(library: LibraryData, id: string, songIds: readonly string[]): EditResult {
  const list = library.lists.find((l) => l.id === id);
  if (!list) return fail('list-not-found');
  const inLibrary = new Set(library.songs.map((s) => s.id));
  const have = new Set(list.songIds);
  const added: string[] = [];
  for (const sid of songIds) {
    if (inLibrary.has(sid) && !have.has(sid)) {
      have.add(sid);
      added.push(sid);
    }
  }
  return withLists(library, library.lists.map((l) => (l.id === id ? { ...l, songIds: [...l.songIds, ...added] } : l)));
}

export function removeFromList(library: LibraryData, id: string, songIds: readonly string[]): EditResult {
  if (!library.lists.some((l) => l.id === id)) return fail('list-not-found');
  const gone = new Set(songIds);
  return withLists(library, library.lists.map((l) => (l.id === id ? { ...l, songIds: l.songIds.filter((s) => !gone.has(s)) } : l)));
}

// Moves a song one place up (-1) or down (1) in a list. At either end it stays put.
export function moveInList(library: LibraryData, id: string, songId: string, delta: -1 | 1): EditResult {
  const list = library.lists.find((l) => l.id === id);
  if (!list) return fail('list-not-found');
  const from = list.songIds.indexOf(songId);
  if (from < 0) return fail('not-found');
  const to = Math.min(Math.max(from + delta, 0), list.songIds.length - 1);
  const ids = [...list.songIds];
  ids.splice(to, 0, ...ids.splice(from, 1));
  return withLists(library, library.lists.map((l) => (l.id === id ? { ...l, songIds: ids } : l)));
}

// True when there is nothing to publish.
export function sameLibrary(a: LibraryData, b: LibraryData): boolean {
  const stored = (library: LibraryData) => {
    const { songs, artists, lists } = linked(library);
    return stableJson({ songs: songs.map(storedSong), artists, lists });
  };
  return stored(a) === stored(b);
}
