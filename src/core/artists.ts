// Singers are stored once, and songs point to them by id. In memory each song also carries its
// singers' details (`artist`, `country`, `artistImage`, `credits`), so search and the screens
// need no lookups. linkArtists fills those in; storedSong takes them off again.

import { normalizeArtist } from './library';
import type { Artist, Song, StoredSong } from './model';

// Remembered, because joining an older library compares every song with every singer.
const keys = new Map<string, string>();
function keyOf(name: string): string {
  let key = keys.get(name);
  if (key === undefined) {
    key = normalizeArtist(name) || name.trim().toLowerCase();
    keys.set(name, key);
  }
  return key;
}

const FEATURING = /[\s(\[](?:feat|ft|featuring)\b/i;
const mainName = (name: string) => name.replace(/[\s(\[]+(?:feat|ft|featuring)\b.*$/i, '').trim() || name.trim();

export const joinNames = (artists: readonly Artist[]) => artists.map((a) => a.name).join(' & ');

// The singers of a song. A song that has not been linked yet has the one it names.
export function creditsOf(song: Song): Artist[] {
  if (song.credits) return song.credits;
  const only: Artist = { id: song.artistKey, name: song.artist };
  if (song.country) only.country = song.country;
  if (song.artistImage) only.image = song.artistImage;
  return [only];
}

// The singer who goes by this name: by their own name first, then by an alias.
export function findArtist(artists: readonly Artist[], name: string): Artist | undefined {
  const key = keyOf(name);
  if (!key) return undefined;
  return artists.find((a) => keyOf(a.name) === key) ?? artists.find((a) => a.aliases?.some((n) => keyOf(n) === key));
}

export function newArtistId(artists: readonly Artist[], name: string): string {
  const taken = new Set(artists.map((a) => a.id));
  const key = keyOf(name);
  let id = key;
  for (let n = 2; taken.has(id); n++) id = `${key}-${n}`;
  return id;
}

export function storedSong(song: Song | StoredSong): StoredSong {
  const { artist: _a, artistKey: _k, artistImage: _i, country: _c, credits: _r, ...stored } = song as Song;
  return { ...stored, artistIds: stored.artistIds ?? [] };
}

// A song whose ids are all known takes its details from those records. Any other song is joined
// by the name it carries, to a record that has it or to a new one, which takes the song's
// country and photo. Records no song points to are dropped.
export function linkArtists(
  songs: readonly (Song | StoredSong)[],
  records: readonly Artist[] = [],
): { songs: Song[]; artists: Artist[] } {
  const artists = records.map((a) => ({ ...a }));
  const byId = new Map(artists.map((a) => [a.id, a]));
  const known = (song: Partial<Song>) => !!song.artistIds?.length && song.artistIds.every((id) => byId.has(id));

  // For singers about to get a record, the spelling used most often (first seen wins a tie).
  const spellings = new Map<string, Map<string, number>>();
  for (const song of songs as Song[]) {
    if (known(song) || !song.artist) continue;
    const name = mainName(song.artist);
    const counts = spellings.get(keyOf(name)) ?? new Map<string, number>();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    spellings.set(keyOf(name), counts);
  }

  const joined = (songs as Song[]).map((song) => {
    if (known(song)) return song;
    const name = (song.artist ?? '').trim();
    const { artistIds: _ids, ...rest } = song;
    if (!name) return { ...rest, artistIds: [] };

    let artist = findArtist(artists, mainName(name));
    if (!artist) {
      const counts = [...spellings.get(keyOf(mainName(name)))!];
      const common = counts.reduce((best, cur) => (cur[1] > best[1] ? cur : best))[0];
      artist = { id: newArtistId(artists, common), name: common };
      artists.push(artist);
      byId.set(artist.id, artist);
    }
    if (!artist.country && song.country) artist.country = song.country;
    if (!artist.image && song.artistImage) artist.image = song.artistImage;
    return { ...rest, artistIds: [artist.id], ...(FEATURING.test(name) ? { credit: name } : {}) };
  });

  const used = new Set<string>();
  const linked = joined.map((song): Song => {
    const credits = song.artistIds!.map((id) => byId.get(id)!);
    credits.forEach((a) => used.add(a.id));
    const { country: _c, artistImage: _i, ...rest } = song as Song;
    const artist = rest.credit ?? (credits.length ? joinNames(credits) : (rest.artist ?? ''));
    const first = credits[0];
    return {
      ...rest,
      artist,
      artistKey: normalizeArtist(first?.name ?? artist),
      credits,
      ...(first?.country ? { country: first.country } : {}),
      ...(first?.image ? { artistImage: first.image } : {}),
    };
  });

  return { songs: linked, artists: artists.filter((a) => used.has(a.id)) };
}
