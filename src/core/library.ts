// Library logic that runs on the phone: artist and title normalization, lookups (facets and
// filters) and duplicate detection. searchSongs is a plain word match; Phase 5 swaps in MiniSearch.

import { creditsOf } from './artists';
import type { QueueItem, Song, SongList, Vocal } from './model';

// Strips accents from Latin letters only. A full NFKD strip would also drop Japanese voiced
// marks (が would become か), so it is limited to the combining diacritics block.
function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .toLowerCase();
}

function squash(text: string): string {
  return text
    .replace(/['’`]/g, '') // Guns N' Roses -> guns n roses
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Text ready to be compared word by word: no accents, capitals or punctuation, nothing left out.
export function plainText(text: string): string {
  return squash(fold(text));
}

// One key per singer, so "Beyoncé", "BEYONCE" and "The Beatles"/"Beatles" group together.
// A "feat." tail is dropped: Queen feat. David Bowie is filed under Queen.
export function normalizeArtist(name: string): string {
  const withoutFeat = fold(name).replace(/[\s(\[]+(?:feat|ft|featuring)\b\.?.*$/, '');
  const key = squash(withoutFeat);
  const withoutThe = key.replace(/^the /, '');
  return withoutThe || key;
}

// Karaoke-style decoration that says nothing about which song it is.
const NOISE = /(karaoke|ktv|instrumental|lyrics|backing track|minus one|sing ?along)/;

// Title key for duplicate detection. Drops trailing "(Karaoke Version)" or "- Karaoke"
// decoration, but keeps "(Live)", which is a different recording.
export function normalizeTitle(title: string): string {
  let text = fold(title).trim();
  for (;;) {
    const bracket = /\s*[(\[][^)\]]*[)\]]\s*$/.exec(text);
    if (bracket && NOISE.test(bracket[0])) {
      text = text.slice(0, bracket.index).trim();
      continue;
    }
    const dash = /\s[-–—|:]\s[^-–—|:]*$/.exec(text);
    if (dash && NOISE.test(dash[0])) {
      text = text.slice(0, dash.index).trim();
      continue;
    }
    break;
  }
  return squash(text);
}

// 1985 -> "1980s". Gives nothing for years that cannot be right.
export function decadeLabel(year: number): string | undefined {
  if (!Number.isInteger(year) || year < 1900 || year > 2099) return undefined;
  return `${Math.floor(year / 10) * 10}s`;
}

// Every word of the query must appear in the title, singer, an alias, a genre or the language.
// Accents and case are ignored. Broken songs are never returned.
export function searchSongs(songs: readonly Song[], query: string): Song[] {
  const words = squash(fold(query)).split(' ').filter(Boolean);
  return songs.filter((s) => {
    if (s.status !== 'live') return false;
    const singers = creditsOf(s).flatMap((a) => [a.name, ...(a.aliases ?? []), a.country ?? '']);
    const haystack = squash(fold([s.title, s.artist, ...singers, ...(s.aliases ?? []), ...s.genres, s.language].join(' ')));
    return words.every((w) => haystack.includes(w));
  });
}

// What the library already knows about a singer, from their other songs: their country and
// their voice (the most common one, the first found if tied). Used to fill in a new song.
export function singerProfile(songs: readonly Song[], artist: string): { country?: string; vocal?: Vocal } {
  const key = normalizeArtist(artist);
  if (!key) return {};
  const mine = songs.filter((s) => singerKeys(s).includes(key));
  const most = <T extends string>(values: (T | undefined)[]): T | undefined => {
    const counts = new Map<T, number>();
    for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    let best: T | undefined;
    for (const [v, n] of counts) if (best === undefined || n > counts.get(best)!) best = v;
    return best;
  };
  const country = most(mine.map((s) => s.country));
  const vocal = most(mine.map((s) => s.vocal));
  return { ...(country ? { country } : {}), ...(vocal ? { vocal } : {}) };
}

// Every name a song's singers go by, as keys.
const singerKeys = (s: Song) => creditsOf(s).flatMap((a) => [a.name, ...(a.aliases ?? [])].map(normalizeArtist));

export interface LibraryFilter {
  artist?: string;
  language?: string;
  country?: string;
  genre?: string;
  decade?: string;
  vocal?: Vocal;
  listId?: string;
}

// Filters combine (AND). Broken songs are never shown. With a listId, results follow list order.
export function filterSongs(songs: readonly Song[], filter: LibraryFilter, lists: readonly SongList[] = []): Song[] {
  const artistKey = filter.artist === undefined ? undefined : normalizeArtist(filter.artist);

  let pool = songs;
  if (filter.listId !== undefined) {
    const list = lists.find((l) => l.id === filter.listId);
    if (!list) return [];
    const byId = new Map(songs.map((s) => [s.id, s]));
    pool = list.songIds.flatMap((id) => byId.get(id) ?? []);
  }

  return pool.filter(
    (s) =>
      s.status === 'live' &&
      (artistKey === undefined ||
        s.artistKey === artistKey ||
        singerKeys(s).includes(artistKey) ||
        (s.aliases?.some((alias) => normalizeArtist(alias) === artistKey) ?? false)) &&
      (filter.language === undefined || s.language === filter.language) &&
      (filter.country === undefined || s.country === filter.country) &&
      (filter.genre === undefined || s.genres.includes(filter.genre)) &&
      (filter.decade === undefined || s.decade === filter.decade) &&
      (filter.vocal === undefined || s.vocal === filter.vocal),
  );
}

export interface Facet {
  key: string;
  label: string;
  count: number;
}

export interface Facets {
  artists: Facet[];
  languages: Facet[];
  countries: Facet[];
  genres: Facet[];
  decades: Facet[];
  vocals: Facet[];
}

const byCountThenLabel = (a: Facet, b: Facet) => b.count - a.count || a.label.localeCompare(b.label);

// Counts for the lookup screens, over live songs only. Pass an already-filtered list to see
// what is left after the other filters.
export function facets(songs: readonly Song[]): Facets {
  const artists = new Map<string, { names: Map<string, number>; count: number }>();
  const languages = new Map<string, number>();
  const countries = new Map<string, number>();
  const genres = new Map<string, number>();
  const decades = new Map<string, number>();
  const vocals = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

  for (const s of songs) {
    if (s.status !== 'live') continue;
    // A duet counts for each of its singers.
    for (const singer of creditsOf(s)) {
      const key = normalizeArtist(singer.name);
      const entry = artists.get(key) ?? { names: new Map<string, number>(), count: 0 };
      entry.count++;
      bump(entry.names, singer.name);
      artists.set(key, entry);
    }
    bump(languages, s.language);
    if (s.country) bump(countries, s.country);
    s.genres.forEach((g) => bump(genres, g));
    if (s.decade) bump(decades, s.decade);
    if (s.vocal) bump(vocals, s.vocal);
  }

  const plain = (map: Map<string, number>): Facet[] =>
    [...map].map(([key, count]) => ({ key, label: key, count })).sort(byCountThenLabel);

  return {
    artists: [...artists]
      .map(([key, { names, count }]) => {
        // Show the spelling used most often (first seen wins a tie).
        const label = [...names].reduce((best, cur) => (cur[1] > best[1] ? cur : best))[0];
        return { key, label, count };
      })
      .sort(byCountThenLabel),
    languages: plain(languages),
    countries: plain(countries),
    genres: plain(genres),
    decades: plain(decades).sort((a, b) => b.key.localeCompare(a.key)), // newest first
    vocals: plain(vocals),
  };
}

// ---- Sorting for the Find screen ---------------------------------------------------------

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// The text a title is sorted by: no accents, no leading quotes or brackets.
const sortKey = (title: string) => fold(title).replace(/^[^\p{L}\p{N}]+/u, '');

// The letter a title is filed under on the A-Z index. Numbers and other alphabets share "#".
export function letterOf(title: string): string {
  const first = [...sortKey(title)][0]?.toUpperCase() ?? '#';
  return /^[A-Z]$/.test(first) ? first : '#';
}

// Alphabetical by title. Titles starting with a number or a non-Latin letter come after Z.
export function sortByTitle(songs: readonly Song[]): Song[] {
  const rank = (t: string) => (letterOf(t) === '#' ? 1 : 0);
  return [...songs].sort((a, b) => rank(a.title) - rank(b.title) || collator.compare(sortKey(a.title), sortKey(b.title)));
}

export interface LetterGroup {
  letter: string;
  songs: Song[];
}

// Splits an already sorted list into one group per first letter, keeping the order.
export function groupByLetter(sorted: readonly Song[]): LetterGroup[] {
  const groups: LetterGroup[] = [];
  for (const song of sorted) {
    const letter = letterOf(song.title);
    const last = groups[groups.length - 1];
    if (last && last.letter === letter) last.songs.push(song);
    else groups.push({ letter, songs: [song] });
  }
  return groups;
}

const songKey = (artist: string, title: string) => `${normalizeArtist(artist)}|${normalizeTitle(title)}`;

// Are two songs the same one? The singer may go by a saved alias, and one title may be saved
// as the other's alias.
function sameSong(a: Song, b: Song): boolean {
  const singer = (x: Song, y: Song) => {
    const known = [...singerKeys(y), ...(y.aliases ?? []).map(normalizeArtist)];
    return x.artistKey === y.artistKey || known.includes(x.artistKey);
  };
  const title = (x: Song, y: Song) => [y.title, ...(y.aliases ?? [])].some((n) => normalizeTitle(n) === normalizeTitle(x.title));
  return (singer(a, b) || singer(b, a)) && (title(a, b) || title(b, a));
}

// Groups of two or more songs with the same singer and title. Includes broken songs.
export function findDuplicates(songs: readonly Song[]): Song[][] {
  const groups: Song[][] = [];
  for (const s of songs) {
    const group = groups.find((g) => g.some((other) => sameSong(s, other)));
    if (group) group.push(s);
    else groups.push([s]);
  }
  return groups.filter((g) => g.length > 1);
}

// The library song a candidate (a pasted link, an AI suggestion) would duplicate, if any.
export function findExisting(
  songs: readonly Song[],
  candidate: { id: string; title: string; artist: string },
): Song | undefined {
  const key = songKey(candidate.artist, candidate.title);
  return songs.find(
    (s) => s.id === candidate.id || [s.artist, ...creditsOf(s).map((a) => a.name)].some((n) => songKey(n, s.title) === key),
  );
}

// Stored YouTube data must be refreshed or deleted within 30 days of fetching it.
export const STALE_AFTER_DAYS = 30;

export function isStale(song: Pick<Song, 'refreshedAt'>, nowMs: number): boolean {
  return nowMs - song.refreshedAt > STALE_AFTER_DAYS * 24 * 60 * 60 * 1000;
}

// What to call a queued song on screen. Library songs come from the library; link songs carry
// their own title and channel.
export function describeItem(
  item: Pick<QueueItem, 'songId' | 'source' | 'meta'>,
  songsById: ReadonlyMap<string, Song>,
): { title: string; artist: string } {
  if (item.source === 'link' && item.meta) return { title: item.meta.title, artist: item.meta.channel };
  const song = songsById.get(item.songId);
  return song ? { title: song.title, artist: song.artist } : { title: 'Unknown song', artist: '' };
}
