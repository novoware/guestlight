import { applyCsv, libraryToJson, mergeImport, parseCsv, parseLibraryJson, songsToCsv } from './libraryTransfer';
import { linked } from './libraryEdit';
import { normalizeArtist } from './library';
import type { LibraryData } from './libraryEdit';
import type { Song } from './model';

const NOW = Date.UTC(2026, 11, 22);
const song = (id: string, title: string, artist: string, extra: Partial<Song> = {}): Song => ({
  id, title, artist, artistKey: normalizeArtist(artist), language: 'English', genres: ['Pop'], durationSec: 200,
  channel: 'Karaoke Co', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: NOW, ...extra,
});
const ID_A = 'aaaaaaaaaaa';
const ID_B = 'bbbbbbbbbbb';
const ID_C = 'ccccccccccc';
const ID_D = 'ddddddddddd';
const lib = (): LibraryData => ({
  songs: [song(ID_A, 'Alpha', 'The Beatles'), song(ID_B, 'Bravo', 'Queen', { country: 'United Kingdom', vocal: 'group', genres: ['Rock', 'Pop'] })],
  lists: [{ id: 'l1', name: 'Favorites', songIds: [ID_A, ID_B] }],
});

describe('JSON export and import', () => {
  it('round-trips a library exactly', () => {
    const parsed = parseLibraryJson(libraryToJson(lib()));
    expect(parsed).toMatchObject({ ok: true, problems: [] });
    if (parsed.ok) expect(parsed.library).toEqual(linked(lib()));
  });

  it('says so when the text is not JSON or not a library', () => {
    expect(parseLibraryJson('hello')).toEqual({ ok: false, error: 'not-json' });
    expect(parseLibraryJson('{"hello":1}')).toEqual({ ok: false, error: 'not-a-library' });
    expect(parseLibraryJson('[1,2]')).toEqual({ ok: false, error: 'not-a-library' });
  });

  it('accepts the starter library file shape, with extra fields', () => {
    const text = JSON.stringify({ version: 3, builtAt: 'x', songs: lib().songs, lists: [] });
    expect(parseLibraryJson(text)).toMatchObject({ ok: true });
  });

  it('keeps good songs and reports each bad one by position, rather than refusing the file', () => {
    const bad = [
      lib().songs[0],
      { ...lib().songs[1], id: 'short' },
      { ...lib().songs[1], title: '' },
      { ...lib().songs[1], durationSec: 'long' },
      { ...lib().songs[1], refreshedAt: undefined },
      { ...lib().songs[0] }, // the same video again
      'nonsense',
    ];
    const parsed = parseLibraryJson(JSON.stringify({ songs: bad, lists: [] }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.library.songs.map((s) => s.id)).toEqual([ID_A]);
    expect(parsed.problems.map((p) => p.where)).toEqual(['song 2', 'song 3', 'song 4', 'song 5', 'song 6', 'song 7']);
  });

  it('fills in what an older export left out, and works out the singer key itself', () => {
    const minimal = { id: ID_A, title: 'Alpha', artist: 'The Beatles', durationSec: 100, language: 'English', channel: 'C', refreshedAt: 5, artistKey: 'wrong' };
    const parsed = parseLibraryJson(JSON.stringify({ songs: [minimal], lists: [] }));
    if (!parsed.ok) throw new Error('refused');
    expect(parsed.library.songs[0]).toMatchObject({ artistKey: 'beatles', genres: [], status: 'live', addedBy: 'host', addedAt: 0 });
  });

  it('drops an image that is not an https link, and a decade or voice it does not know', () => {
    const odd = { ...lib().songs[0], artistImage: 'javascript:alert(1)', decade: 'long ago', vocal: 'robot' };
    const parsed = parseLibraryJson(JSON.stringify({ songs: [odd], lists: [] }));
    if (!parsed.ok) throw new Error('refused');
    const s = parsed.library.songs[0]!;
    expect('artistImage' in s || 'decade' in s || 'vocal' in s).toBe(false);
    const good = parseLibraryJson(JSON.stringify({ songs: [{ ...odd, artistImage: 'https://upload.wikimedia.org/x.jpg', decade: '1980s', vocal: 'duet' }], lists: [] }));
    if (!good.ok) throw new Error('refused');
    expect(good.library.songs[0]).toMatchObject({ artistImage: 'https://upload.wikimedia.org/x.jpg', decade: '1980s', vocal: 'duet' });
  });

  it('keeps lists, leaving out songs that are not in the file, and reports a broken list', () => {
    const text = JSON.stringify({
      songs: lib().songs,
      lists: [{ id: 'l1', name: 'Mix', songIds: [ID_A, 'gone', ID_B] }, { id: 'l2', name: '' }, 7],
    });
    const parsed = parseLibraryJson(text);
    if (!parsed.ok) throw new Error('refused');
    expect(parsed.library.lists).toEqual([{ id: 'l1', name: 'Mix', songIds: [ID_A, ID_B] }]);
    expect(parsed.problems.map((p) => p.where)).toEqual(['list 2', 'list 3']);
  });
});

describe('mergeImport', () => {
  it('adds new songs, skips ones already there (same video, or same singer and title), and counts both', () => {
    const imported: LibraryData = {
      songs: [song(ID_A, 'Whatever', 'Anyone'), song(ID_C, 'Bravo (Karaoke Version)', 'Queen'), song(ID_D, 'Delta', 'ABBA')],
      lists: [],
    };
    const merged = mergeImport(lib(), imported);
    expect(merged.added).toBe(1);
    expect(merged.skipped).toBe(2);
    expect(merged.library.songs.map((s) => s.id)).toEqual([ID_A, ID_B, ID_D]);
  });

  it('adds new lists, and puts the songs of a list with a known name into it', () => {
    const imported: LibraryData = {
      songs: [song(ID_D, 'Delta', 'ABBA')],
      lists: [{ id: 'x1', name: 'favorites', songIds: [ID_D] }, { id: 'x2', name: 'Duets', songIds: [ID_D] }],
    };
    const { library } = mergeImport(lib(), imported);
    expect(library.lists.map((l) => [l.name, l.songIds])).toEqual([
      ['Favorites', [ID_A, ID_B, ID_D]],
      ['Duets', [ID_D]],
    ]);
  });

  it('counts how many imported songs are already past the 30-day limit', () => {
    const old = song(ID_D, 'Delta', 'ABBA', { refreshedAt: NOW - 40 * 86_400_000 });
    expect(mergeImport(lib(), { songs: [old], lists: [] }, NOW).stale).toBe(1);
    expect(mergeImport(lib(), { songs: [old], lists: [] }).stale).toBe(0); // no clock given
  });
});

describe('CSV', () => {
  it('parses quotes, commas and line breaks inside cells, CRLF, and a leading byte-order mark', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"two\nlines",z\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', 'z'],
    ]);
  });

  it('exports a header and one row per song, genres joined with semicolons', () => {
    const lines = songsToCsv(lib().songs).trim().split('\n');
    expect(lines[0]).toBe('id,title,artist,language,country,genres,decade,vocal,status,durationSec,channel');
    expect(lines[2]).toBe(`${ID_B},Bravo,Queen,English,United Kingdom,Rock;Pop,,group,live,200,Karaoke Co`);
  });

  it('quotes cells that need it and defuses spreadsheet formulas', () => {
    const csv = songsToCsv([song(ID_A, 'Hello, "World"', '=SUM(A1)')]);
    expect(csv).toContain('"Hello, ""World"""');
    expect(csv).toContain("'=SUM(A1)");
  });

  it('applies edits from a spreadsheet to songs by id, leaving the rest alone', () => {
    const csv = `id,title,genres,country,vocal\n${ID_A},Alpha Remastered,Rock;Disco,United Kingdom,duet\n`;
    const result = applyCsv(lib(), csv);
    expect(result.problems).toEqual([]);
    expect(result.updated).toBe(1);
    expect(result.library.songs[0]).toMatchObject({ title: 'Alpha Remastered', genres: ['Rock', 'Disco'], country: 'United Kingdom', vocal: 'duet', artist: 'The Beatles' });
    expect(result.library.songs[1]).toEqual(linked(lib()).songs[1]);
  });

  it('round-trips an export without changing anything', () => {
    const result = applyCsv(lib(), songsToCsv(lib().songs));
    expect(result.updated).toBe(0);
    expect(result.library).toEqual(lib());
  });

  it('round-trips a title that starts like a formula', () => {
    const l: LibraryData = { songs: [song(ID_A, '-Minus One', 'Band')], lists: [] };
    expect(applyCsv(l, songsToCsv(l.songs)).library).toEqual(l);
  });

  it('empties an optional cell by leaving it blank', () => {
    const result = applyCsv(lib(), `id,country,vocal\n${ID_B},,\n`);
    expect('country' in result.library.songs[1]!).toBe(false);
    expect('vocal' in result.library.songs[1]!).toBe(false);
  });

  it('reports a row it cannot use by line number, and still applies the good rows', () => {
    const csv = [
      'id,title,vocal',
      `${ID_A},New title,duet`,
      `${ID_B},,male`, // empty title
      `${ID_B},Fine,robot`, // unknown voice
      'zzzzzzzzzzz,Ghost,male', // not in the library
    ].join('\n');
    const result = applyCsv(lib(), csv);
    expect(result.updated).toBe(1);
    expect(result.problems.map((p) => p.where)).toEqual(['line 3', 'line 4', 'line 5']);
    expect(result.library.songs[0]!.title).toBe('New title');
    expect(result.library.songs[1]!.title).toBe('Bravo');
  });

  it('needs an id column', () => {
    expect(applyCsv(lib(), 'title\nAlpha').problems.map((p) => p.where)).toEqual(['header']);
  });

  it('does not add songs that are not in the library: a spreadsheet cannot vouch for a YouTube video', () => {
    const result = applyCsv(lib(), 'id,title,artist\nzzzzzzzzzzz,Ghost,Someone\n');
    expect(result.library.songs).toHaveLength(2);
  });
});

describe('singers in files', () => {
  const duet = () => {
    const library = linked(lib());
    return linked({
      ...library,
      songs: library.songs.map((s) => (s.id === ID_A ? { ...s, artistIds: ['queen', 'beatles'], artist: 'Queen & The Beatles' } : s)),
    });
  };

  it('stores each singer once in JSON, and reads a duet back', () => {
    const json = libraryToJson(duet());
    const file = JSON.parse(json);
    expect(file.artists).toHaveLength(2);
    expect(file.songs[0].artistIds).toEqual(['queen', 'beatles']);
    expect(file.songs[0]).not.toHaveProperty('artist');
    const parsed = parseLibraryJson(json);
    if (!parsed.ok) throw new Error('not read');
    expect(parsed.library).toEqual(duet());
  });

  it('lists a duet\'s singers apart in the spreadsheet, and changes nothing when it comes back', () => {
    const csv = songsToCsv(duet().songs);
    expect(csv).toContain('Queen;The Beatles');
    const result = applyCsv(duet(), csv);
    expect(result.updated).toBe(0);
    expect(result.problems).toEqual([]);
  });

  it('joins imported songs to the singers the library already has', () => {
    const imported = linked({ songs: [song('ccccccccccc', 'Charlie', 'beatles'), song('ddddddddddd', 'Delta', 'ABBA')], lists: [] });
    const merged = mergeImport(lib(), imported).library;
    expect(merged.artists!.map((a) => a.name)).toEqual(['The Beatles', 'Queen', 'ABBA']);
    expect(merged.songs[2]!.artist).toBe('The Beatles');
  });

  it('gives a singer the country from any changed row, on all their songs', () => {
    const two = lib();
    two.songs.push(song('ccccccccccc', 'Charlie', 'Queen', { country: 'United Kingdom' }));
    const result = applyCsv(two, `id,country\n${ID_B},Japan\nccccccccccc,United Kingdom\n`);
    expect(result.problems).toEqual([]);
    expect(result.updated).toBe(2);
    expect(result.library.songs.filter((s) => s.artist === 'Queen').map((s) => s.country)).toEqual(['Japan', 'Japan']);
  });

  it('reports two different new countries for one singer, and changes neither', () => {
    const two = lib();
    two.songs.push(song('ccccccccccc', 'Charlie', 'Queen', { country: 'United Kingdom' }));
    const result = applyCsv(two, `id,country\n${ID_B},Japan\nccccccccccc,Korea\n`);
    expect(result.problems.map((p) => p.message)).toEqual(['Queen has more than one country in the spreadsheet']);
    expect(result.updated).toBe(0);
  });
});
