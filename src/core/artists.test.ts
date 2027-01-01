// @vitest-environment node
import { findArtist, linkArtists, storedSong } from './artists';
import { normalizeArtist } from './library';
import type { Artist, Song } from './model';

// A song as it was stored before singers had records of their own.
const old = (id: string, artist: string, extra: Partial<Song> = {}): Song => ({
  id, title: id, artist, artistKey: normalizeArtist(artist), language: 'English', genres: [], durationSec: 200,
  channel: 'Co', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0, ...extra,
});

describe('linkArtists on songs that name their singer', () => {
  it('makes one record per singer, under the most common spelling, with the first country and photo found', () => {
    const { songs, artists } = linkArtists([
      old('a', 'beyonce'),
      old('b', 'Beyoncé', { country: 'United States' }),
      old('c', 'Beyoncé', { artistImage: 'https://img/b.jpg', country: 'Elsewhere' }),
    ]);
    expect(artists).toEqual([{ id: 'beyonce', name: 'Beyoncé', country: 'United States', image: 'https://img/b.jpg' }]);
    expect(songs.map((s) => [s.artistIds, s.artist, s.country, s.artistImage])).toEqual(
      Array(3).fill([['beyonce'], 'Beyoncé', 'United States', 'https://img/b.jpg']),
    );
  });

  it('keeps how a song credits a featured guest, filed under the main singer', () => {
    const { songs, artists } = linkArtists([old('a', 'Queen'), old('b', 'Queen feat. David Bowie')]);
    expect(artists.map((a) => a.name)).toEqual(['Queen']);
    expect(songs[1]).toMatchObject({ artist: 'Queen feat. David Bowie', credit: 'Queen feat. David Bowie', artistIds: ['queen'] });
  });

  it('joins a song to a record that already knows the name as an alias', () => {
    const records: Artist[] = [{ id: 'x1', name: '陳奕迅', aliases: ['Eason Chan'] }];
    const { songs, artists } = linkArtists([old('a', 'Eason Chan')], records);
    expect(artists).toEqual(records);
    expect(songs[0]).toMatchObject({ artist: '陳奕迅', artistIds: ['x1'] });
  });

  it('does not give a new singer an id that is taken', () => {
    const renamed: Artist[] = [{ id: 'abba', name: 'Björn' }];
    const { artists } = linkArtists([{ ...old('a', 'Björn'), artistIds: ['abba'] }, old('b', 'ABBA')], renamed);
    expect(artists.map((a) => a.id)).toEqual(['abba', 'abba-2']);
  });
});

describe('linkArtists on songs that point to their singers', () => {
  const records: Artist[] = [{ id: '1', name: 'Elton John', country: 'United Kingdom' }, { id: '2', name: 'Kiki Dee' }];

  it('takes every detail from the records, ignoring what the song says', () => {
    const { songs } = linkArtists([{ ...old('a', 'Stale', { country: 'Stale', artistImage: 'https://old' }), artistIds: ['1'] }], records);
    expect(songs[0]).toMatchObject({ artist: 'Elton John', artistKey: 'elton john', country: 'United Kingdom' });
    expect('artistImage' in songs[0]!).toBe(false);
  });

  it('names every singer of a duet, and drops records nobody points to', () => {
    const { songs, artists } = linkArtists(
      [{ ...old('a', ''), artistIds: ['1', '2'] }],
      [...records, { id: '3', name: 'Nobody' }],
    );
    expect(songs[0]!.artist).toBe('Elton John & Kiki Dee');
    expect(songs[0]!.credits!.map((a) => a.name)).toEqual(['Elton John', 'Kiki Dee']);
    expect(artists.map((a) => a.id)).toEqual(['1', '2']);
  });

  it('changes nothing when run again', () => {
    const once = linkArtists([old('a', 'Queen', { country: 'United Kingdom' })]);
    expect(linkArtists(once.songs, once.artists)).toEqual(once);
  });
});

describe('storedSong', () => {
  it('holds the singers by id only', () => {
    const [song] = linkArtists([old('a', 'Queen', { country: 'United Kingdom', artistImage: 'https://img/q' })]).songs;
    const stored = storedSong(song!);
    expect(stored.artistIds).toEqual(['queen']);
    for (const field of ['artist', 'artistKey', 'country', 'artistImage', 'credits']) expect(stored).not.toHaveProperty(field);
  });
});

describe('findArtist', () => {
  it('prefers a singer of that name to one who has it as an alias', () => {
    const records: Artist[] = [{ id: '1', name: 'A', aliases: ['The Band'] }, { id: '2', name: 'Band' }];
    expect(findArtist(records, 'band')!.id).toBe('2');
  });
});
