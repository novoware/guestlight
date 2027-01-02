// Getting a library in and out of Studio as text.
//
// JSON is the whole library (songs and lists): for backup, for moving between hosts, and for the
// first import of the starter songs. CSV is for tagging in a spreadsheet: it can change the tags
// of songs already in the library, but it never adds songs, because a spreadsheet cannot vouch
// for a YouTube video (every video comes from a YouTube API response).
//
// Both are forgiving in the same way: a bad row is reported by position and left out, and the
// good rows still go through.

import { findArtist, linkArtists, newArtistId, storedSong } from './artists';
import { findExisting, isStale, normalizeArtist } from './library';
import { stableJson } from './libraryChunks';
import { addToList, bulkEdit, linked, updateSong, type LibraryData, type SongEdit } from './libraryEdit';
import type { Artist, Song, SongList, Vocal } from './model';

export interface ImportProblem {
  where: string; // "song 3", "list 2", "line 7", "header"
  message: string;
}

const VOCALS: readonly Vocal[] = ['male', 'female', 'duet', 'group'];
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

// ---- JSON ------------------------------------------------------------------------------

export function libraryToJson(library: LibraryData): string {
  const { songs, artists, lists } = linked(library);
  return JSON.stringify({ artists, songs: songs.map(storedSong), lists }, null, 2);
}

export type ParseResult =
  | { ok: true; library: LibraryData; problems: ImportProblem[] }
  | { ok: false; error: 'not-json' | 'not-a-library' };

// Optional singer details, kept only when they look right. The image is shown in the app, so
// it must be an https link.
function readDetails(country: unknown, image: unknown): { country?: string; image?: string } {
  const out: { country?: string; image?: string } = {};
  if (text(country)) out.country = text(country);
  if (/^https:\/\/\S+$/.test(text(image))) out.image = text(image);
  return out;
}

function readArtist(raw: unknown): Artist | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const name = text(raw.name);
  if (!id || !name) return null;
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.map(text).filter(Boolean) : [];
  return { id, name, ...(aliases.length ? { aliases } : {}), ...readDetails(raw.country, raw.image) };
}

// Checks one song from a file. Gives the song, or why it cannot be used. It names its singers
// by id (`records`), or, in an older file, by name.
function readSong(raw: unknown, records: ReadonlyMap<string, Artist>): { song: Song } | { why: string } {
  if (!isRecord(raw)) return { why: 'not a song' };
  const id = text(raw.id);
  if (!VIDEO_ID.test(id)) return { why: 'the video id is not a YouTube video id' };
  const title = text(raw.title);
  if (!title) return { why: 'no title' };
  const artistIds = Array.isArray(raw.artistIds) ? [...new Set(raw.artistIds.map(text))].filter((a) => records.has(a)) : [];
  const credit = text(raw.credit);
  const artist = artistIds.length ? credit || artistIds.map((a) => records.get(a)!.name).join(' & ') : text(raw.artist);
  if (!artist) return { why: 'no singer' };
  const language = text(raw.language);
  if (!language) return { why: 'no language' };
  // No length is all right where it is still to be fetched (a backup leaves it out), or never
  // will be (the video is gone).
  const unknownLength = raw.durationSec === 0 && (raw.refreshedAt === 0 || raw.status === 'broken');
  if (typeof raw.durationSec !== 'number' || !Number.isFinite(raw.durationSec) || (raw.durationSec <= 0 && !unknownLength)) {
    return { why: 'no usable duration' };
  }
  if (typeof raw.refreshedAt !== 'number' || !Number.isFinite(raw.refreshedAt)) return { why: 'no refreshedAt (when the YouTube data was last checked)' };

  const song: Song = {
    id,
    title,
    artist,
    artistKey: normalizeArtist(artist),
    language,
    genres: Array.isArray(raw.genres) ? raw.genres.map(text).filter(Boolean) : [],
    durationSec: raw.durationSec,
    channel: text(raw.channel),
    addedAt: typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt) ? raw.addedAt : 0,
    addedBy: raw.addedBy === 'ai' ? 'ai' : 'host',
    status: raw.status === 'broken' ? 'broken' : 'live',
    refreshedAt: raw.refreshedAt,
  };
  if (artistIds.length) {
    song.artistIds = artistIds;
    if (credit) song.credit = credit;
  } else {
    const details = readDetails(raw.country, raw.artistImage);
    if (details.country) song.country = details.country;
    if (details.image) song.artistImage = details.image;
  }
  const decade = text(raw.decade);
  if (/^\d{3}0s$/.test(decade)) song.decade = decade;
  if (VOCALS.includes(raw.vocal as Vocal)) song.vocal = raw.vocal as Vocal;
  if (Array.isArray(raw.aliases)) {
    const aliases = raw.aliases.map(text).filter(Boolean);
    if (aliases.length) song.aliases = aliases;
  }
  return { song };
}

export function parseLibraryJson(input: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    return { ok: false, error: 'not-json' };
  }
  if (!isRecord(value) || !Array.isArray(value.songs)) return { ok: false, error: 'not-a-library' };

  const problems: ImportProblem[] = [];
  const songs: Song[] = [];
  const seen = new Set<string>();
  const records = new Map<string, Artist>();
  for (const raw of Array.isArray(value.artists) ? value.artists : []) {
    const artist = readArtist(raw);
    if (artist) records.set(artist.id, artist);
  }
  value.songs.forEach((raw, i) => {
    const result = readSong(raw, records);
    if ('why' in result) problems.push({ where: `song ${i + 1}`, message: result.why });
    else if (seen.has(result.song.id)) problems.push({ where: `song ${i + 1}`, message: 'the same video appears twice' });
    else {
      seen.add(result.song.id);
      songs.push(result.song);
    }
  });

  const lists: SongList[] = [];
  const rawLists = Array.isArray(value.lists) ? value.lists : [];
  rawLists.forEach((raw, i) => {
    const id = isRecord(raw) ? text(raw.id) : '';
    const name = isRecord(raw) ? text(raw.name) : '';
    if (!isRecord(raw) || !id || !name) {
      problems.push({ where: `list ${i + 1}`, message: 'a list needs an id and a name' });
      return;
    }
    const ids = Array.isArray(raw.songIds) ? raw.songIds.filter((s): s is string => typeof s === 'string' && seen.has(s)) : [];
    lists.push({ id, name, songIds: [...new Set(ids)] });
  });

  return { ok: true, library: { ...linkArtists(songs, [...records.values()]), lists }, problems };
}

export interface MergeResult {
  library: LibraryData;
  added: number;
  skipped: number; // already in the library: the same video, or the same singer and title
  stale: number; // added songs whose YouTube data is already past the 30-day limit
}

// Adds an imported library to the current one. Nothing existing is changed or removed.
export function mergeImport(current: LibraryData, imported: LibraryData, nowMs?: number): MergeResult {
  const start = linked(current);
  const incoming = linked(imported);
  const artists = [...start.artists];
  let library: LibraryData = { songs: [...start.songs], artists, lists: start.lists.map((l) => ({ ...l })) };
  let added = 0;
  let skipped = 0;
  let stale = 0;
  const idMap = new Map<string, string>(); // imported id -> the id it has in the library

  // The id a singer from the file has here: a singer of that name if the library has one.
  const singer = (from: Artist): string => {
    const known = findArtist(artists, from.name);
    if (known) return known.id;
    const added = { ...from, id: newArtistId(artists, from.name) };
    artists.push(added);
    return added.id;
  };

  for (const song of incoming.songs) {
    const existing = findExisting(library.songs, song);
    if (existing) {
      skipped++;
      idMap.set(song.id, existing.id);
    } else {
      const artistIds = [...new Set(song.credits!.map(singer))];
      library = { ...library, songs: [...library.songs, { ...song, artistIds }] };
      idMap.set(song.id, song.id);
      added++;
      if (nowMs !== undefined && isStale(song, nowMs)) stale++;
    }
  }

  for (const list of imported.lists) {
    const songIds = list.songIds.map((id) => idMap.get(id)).filter((id): id is string => id !== undefined);
    const same = library.lists.find((l) => l.name.toLowerCase() === list.name.toLowerCase());
    if (same) {
      const result = addToList(library, same.id, songIds);
      if (result.ok) library = result.library;
    } else {
      let id = list.id;
      for (let n = 2; library.lists.some((l) => l.id === id); n++) id = `${list.id}-${n}`;
      library = { ...library, lists: [...library.lists, { id, name: list.name, songIds: [...new Set(songIds)] }] };
    }
  }
  return { library: linked(library), added, skipped, stale };
}

// ---- CSV -------------------------------------------------------------------------------

const COLUMNS = ['id', 'title', 'artist', 'language', 'country', 'genres', 'decade', 'vocal', 'status', 'durationSec', 'channel'] as const;
// Cells a spreadsheet would run as a formula get a leading apostrophe on the way out, and lose it
// on the way back in.
const FORMULA = /^[=+\-@\t\r]/;

function cell(value: string): string {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const uncell = (value: string) => (/^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value);

export function songsToCsv(songs: readonly Song[]): string {
  const rows = songs.map((s) =>
    [s.id, s.title, (s.credits?.length ?? 0) > 1 && !s.credit ? s.credits!.map((a) => a.name).join(';') : s.artist, s.language, s.country ?? '', s.genres.join(';'), s.decade ?? '', s.vocal ?? '', s.status, String(s.durationSec), s.channel]
      .map(cell)
      .join(','),
  );
  return [COLUMNS.join(','), ...rows].join('\n') + '\n';
}

// Splits CSV text into rows of cells: quotes, commas and line breaks inside quotes, CRLF, and a
// leading byte-order mark (Excel adds one).
export function parseCsv(input: string): string[][] {
  const src = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    field = '';
    if (row.length > 1 || row[0] !== '') rows.push(row); // skip blank lines
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c === '\r') {
      if (src[i + 1] === '\n') i++;
      endRow();
    } else field += c;
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

export interface CsvResult {
  library: LibraryData;
  updated: number; // songs whose tags actually changed
  problems: ImportProblem[];
}

// Applies a spreadsheet's edits to songs already in the library, matched by id. Only the columns
// present are used, in any order; a blank country, decade or voice clears it. Rows that name a
// song that is not in the library, or hold a bad value, are reported and skipped.
export function applyCsv(library: LibraryData, input: string): CsvResult {
  const rows = parseCsv(input);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name.toLowerCase());
  const idCol = col('id');
  if (idCol < 0) return { library, updated: 0, problems: [{ where: 'header', message: 'the first row must name the columns, and one must be "id"' }] };

  const problems: ImportProblem[] = [];
  const original: LibraryData = linked(library);
  let current = original;
  // Country is the singer's, and every row of theirs repeats it: only a cell that was changed
  // counts, and changed cells must agree.
  const countries = new Map<string, { values: Set<string>; where: string }>();

  rows.slice(1).forEach((row, i) => {
    const where = `line ${i + 2}`;
    const get = (name: string): string | undefined => {
      const c = col(name);
      return c < 0 ? undefined : uncell(row[c] ?? '').trim();
    };
    const id = (row[idCol] ?? '').trim();
    const before = current.songs.find((s) => s.id === id);
    if (!before) {
      problems.push({ where, message: `${id || 'a row with no id'} is not in the library; add songs by link, not by spreadsheet` });
      return;
    }

    const edit: SongEdit = {};
    const title = get('title');
    if (title !== undefined) edit.title = title;
    const artist = get('artist');
    if (artist !== undefined) {
      const names = artist.split(';').map((n) => n.trim()).filter(Boolean);
      if (names.length > 1) {
        if (names.join(';') !== before.credits?.map((a) => a.name).join(';')) edit.artists = names;
      } else edit.artist = artist;
    }
    const language = get('language');
    if (language) edit.language = language;
    const genres = get('genres');
    if (genres !== undefined) edit.genres = genres.split(';');
    const decade = get('decade');
    if (decade !== undefined) {
      if (decade && !/^\d{3}0s$/.test(decade)) return void problems.push({ where, message: `"${decade}" is not a decade like 1980s` });
      edit.decade = decade || null;
    }
    const vocal = get('vocal');
    if (vocal !== undefined) {
      if (vocal && !VOCALS.includes(vocal as Vocal)) return void problems.push({ where, message: `"${vocal}" is not a voice (male, female, duet, group)` });
      edit.vocal = (vocal as Vocal) || null;
    }
    const status = get('status');
    if (status) {
      if (status !== 'live' && status !== 'broken') return void problems.push({ where, message: `"${status}" is not a status (live, broken)` });
      edit.status = status;
    }

    const result = updateSong(current, id, edit);
    if (!result.ok) {
      problems.push({ where, message: result.error === 'empty-title' ? 'the title is empty' : result.error === 'empty-artist' ? 'the singer is empty' : result.error });
      return;
    }
    current = result.library;
    const country = get('country');
    const was = original.songs.find((s) => s.id === id)!.country ?? '';
    if (country !== undefined && country !== was) {
      const singer = current.songs.find((s) => s.id === id)!.artistIds![0]!;
      const entry = countries.get(singer) ?? { values: new Set<string>(), where };
      entry.values.add(country);
      countries.set(singer, entry);
    }
  });

  for (const [singer, { values, where }] of countries) {
    const theirs = current.songs.filter((s) => s.artistIds![0] === singer);
    const [country] = values;
    if (values.size > 1) {
      problems.push({ where, message: `${theirs[0]!.artist} has more than one country in the spreadsheet` });
      continue;
    }
    const result = bulkEdit(current, theirs.map((s) => s.id), { country: country || null });
    if (result.ok) current = result.library;
  }

  const beforeById = new Map(original.songs.map((s) => [s.id, stableJson(s)]));
  const updated = current.songs.filter((s) => stableJson(s) !== beforeById.get(s.id)).length;
  return { library: updated ? current : library, updated, problems };
}
