// Studio's editing operations on a library, as pure functions: each takes the library and gives
// back a new one, or says why it refused. Nothing here saves anything; the host reviews the
// changes and publishes them (the LibraryWriter port).

import { findExisting, normalizeArtist } from './library';
import { stableJson } from './libraryChunks';
import type { Song, SongList, Vocal } from './model';
import { canonicalTag, canonicalTags, suggestTags } from './taxonomy';

export interface LibraryData {
  songs: Song[];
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
  | 'bad-address';

export type EditResult = { ok: true; library: LibraryData } | { ok: false; error: EditError };
export type AddResult = EditResult | { ok: false; error: 'duplicate'; existingId: string };

const fail = (error: EditError): EditResult => ({ ok: false, error });
const done = (library: LibraryData): EditResult => ({ ok: true, library });

// ---- songs -----------------------------------------------------------------------------

// What can be changed on one song. null removes an optional field.
export interface SongEdit {
  title?: string;
  artist?: string;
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
function setOptional(song: Song, key: 'country' | 'artistImage' | 'decade' | 'vocal', value: string | null | undefined): Song {
  if (value === undefined) return song;
  const next: Record<string, unknown> = { ...song };
  const text = value === null ? '' : value.trim();
  if (text === '') delete next[key];
  else next[key] = text;
  return next as unknown as Song;
}

function tidy(song: Song, library: LibraryData): Song {
  const { genres: knownGenres, languages: knownLanguages } = suggestTags(library.songs);
  return {
    ...song,
    title: song.title.trim(),
    artist: song.artist.trim(),
    artistKey: normalizeArtist(song.artist),
    language: canonicalTag(song.language, knownLanguages),
    genres: canonicalTags(song.genres, knownGenres),
  };
}

const check = (song: Song): EditError | null => (!song.title.trim() ? 'empty-title' : !song.artist.trim() ? 'empty-artist' : null);

// The photo the library has for a singer, if any.
const photoOf = (songs: readonly Song[], artistKey: string) => songs.find((s) => s.artistKey === artistKey && s.artistImage)?.artistImage;

const withPhoto = (song: Song, image: string | undefined): Song =>
  song.artistImage || !image ? song : { ...song, artistImage: image };

export function setSingerPhoto(library: LibraryData, artistKey: string, address: string): EditResult {
  const image = address.trim();
  if (!/^https:\/\/\S+$/.test(image)) return fail('bad-address');
  const mine = library.songs.filter((s) => s.artistKey === artistKey);
  if (mine.length === 0) return fail('not-found');
  return done(replaceSongs(library, new Map(mine.map((s) => [s.id, { ...s, artistImage: image }]))));
}

export function addSong(library: LibraryData, song: Song): AddResult {
  const tidied = withPhoto(tidy(song, library), photoOf(library.songs, normalizeArtist(song.artist)));
  const problem = check(tidied);
  if (problem) return fail(problem);
  const existing = findExisting(library.songs, tidied);
  if (existing) return { ok: false, error: 'duplicate', existingId: existing.id };
  return done({ ...library, songs: [...library.songs, tidied] });
}

// Swaps a song for another video of the same song (the broken-song fix). The new song takes the
// old one's place in the library and in every list. It may repeat the old song's title and
// singer, but not another song already in the library.
export function replaceSong(library: LibraryData, oldId: string, replacement: Song): AddResult {
  if (!library.songs.some((s) => s.id === oldId)) return fail('not-found');
  const others: LibraryData = { ...library, songs: library.songs.filter((s) => s.id !== oldId) };
  const tidied = tidy(replacement, others);
  const problem = check(tidied);
  if (problem) return fail(problem);
  const existing = findExisting(others.songs, tidied);
  if (existing) return { ok: false, error: 'duplicate', existingId: existing.id };
  return done({
    songs: library.songs.map((s) => (s.id === oldId ? tidied : s)),
    lists: library.lists.map((l) => {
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
  next = setOptional(next, 'country', edit.country);
  next = setOptional(next, 'artistImage', edit.artistImage);
  next = setOptional(next, 'decade', edit.decade);
  next = setOptional(next, 'vocal', edit.vocal);
  return next;
}

function replaceSongs(library: LibraryData, changed: Map<string, Song>): LibraryData {
  return { ...library, songs: library.songs.map((s) => changed.get(s.id) ?? s) };
}

export function updateSong(library: LibraryData, id: string, edit: SongEdit): EditResult {
  const song = library.songs.find((s) => s.id === id);
  if (!song) return fail('not-found');
  let next = tidy(applyEdit(song, edit), library);
  // A photo belongs to the singer, not the song.
  if (next.artistKey !== song.artistKey) {
    const { artistImage: _old, ...rest } = next;
    next = withPhoto(rest, photoOf(library.songs, next.artistKey));
  }
  const problem = check(next);
  if (problem) return fail(problem);
  return done(replaceSongs(library, new Map([[id, next]])));
}

export function bulkEdit(library: LibraryData, ids: readonly string[], edit: BulkEdit): EditResult {
  if (ids.length === 0) return fail('nothing-selected');
  const byId = new Map(library.songs.map((s) => [s.id, s]));
  if (ids.some((id) => !byId.has(id))) return fail('not-found');
  const { addGenres = [], removeGenres = [], ...fields } = edit;
  const remove = new Set(removeGenres.map((g) => g.trim().toLowerCase()));
  const changed = new Map<string, Song>();
  for (const id of new Set(ids)) {
    const song = byId.get(id)!;
    const edited = applyEdit(song, fields);
    edited.genres = [...edited.genres.filter((g) => !remove.has(g.toLowerCase())), ...addGenres];
    changed.set(id, tidy(edited, library));
  }
  return done(replaceSongs(library, changed));
}

export function removeSongs(library: LibraryData, ids: readonly string[]): EditResult {
  if (ids.length === 0) return fail('nothing-selected');
  const gone = new Set(ids);
  return done({
    songs: library.songs.filter((s) => !gone.has(s.id)),
    lists: library.lists.map((l) => ({ ...l, songIds: l.songIds.filter((id) => !gone.has(id)) })),
  });
}

// Files every song of the given singer keys under one name (for "Beatles" and "The Beatles").
export function mergeSingers(library: LibraryData, artistKeys: readonly string[], name: string): EditResult {
  const artist = name.trim();
  if (!artist) return fail('empty-artist');
  const keys = new Set(artistKeys);
  const hit = library.songs.filter((s) => keys.has(s.artistKey));
  if (hit.length === 0) return fail('not-found');
  const artistKey = normalizeArtist(artist);
  // The old names are kept as aliases, so guests still find the songs by them.
  const rename = (s: Song): Song => {
    const names = [...(s.aliases ?? []), s.artist].filter((n) => n.toLowerCase() !== artist.toLowerCase());
    const aliases = [...new Set(names)];
    const { aliases: _old, ...rest } = s;
    return { ...rest, artist, artistKey, ...(aliases.length ? { aliases } : {}) };
  };
  const image = hit.find((s) => s.artistImage)?.artistImage ?? photoOf(library.songs, artistKey);
  return done(replaceSongs(library, new Map(hit.map((s) => [s.id, withPhoto(rename(s), image)]))));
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
  return stableJson(a) === stableJson(b);
}
