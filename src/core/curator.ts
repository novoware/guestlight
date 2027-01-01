// What the AI curator says, checked before Studio believes any of it. The AI proposes songs and
// their tags only: nothing here ever carries a video id or a link. Videos come from YouTube, and
// the AI can only point at one of them by its position in the list it was shown.

import { creditsOf } from './artists';
import { normalizeArtist, normalizeTitle } from './library';
import type { Song, Vocal } from './model';
import { canonicalTag, canonicalTags, suggestTags } from './taxonomy';

export interface Suggestion {
  title: string;
  artist: string; // one singer or band
  otherArtists?: string[]; // the further singers of a duet
  language: string;
  genres: string[];
  country?: string;
  decade?: string;
  vocal?: Vocal;
  durationSec?: number; // the original recording's length: a hint for matching, never stored
  titleAliases?: string[]; // other spellings of the title: "Shi Nian", "Ten Years"
  artistAliases?: string[]; // other names of the singer: "Eason Chan"
}

// A singer as the AI understood what the host typed.
export interface SingerName {
  name: string; // as written where the singer is from: 陳奕迅
  aliases: string[];
  language: string; // the language they mostly sing in
}

// A song the AI read from a video's title, tied to that video's position.
export interface Identified {
  index: number;
  suggestion: Suggestion;
}

const VOCALS: readonly string[] = ['male', 'female', 'duet', 'group'];

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 200) : '');

const texts = (value: unknown, max: number): string[] =>
  Array.isArray(value) ? value.map(text).filter(Boolean).slice(0, max) : [];

const entries = (raw: unknown): unknown[] => {
  const { songs } = record(raw);
  return Array.isArray(songs) ? songs : [];
};

// Names the AI joined although it was asked not to. A comma or slash is part of some band names,
// so those separate singers only on a duet. "&" never does: "Simon & Garfunkel" is one act.
const JOINED = /[|｜、]/;
const JOINED_IN_A_DUET = /[|｜、,，/／]/;

function singersOf(artist: string, others: readonly string[], vocal: string): string[] {
  const separator = vocal === 'duet' ? JOINED_IN_A_DUET : JOINED;
  return unique([artist, ...others].flatMap((name) => name.split(separator).map((n) => n.trim())));
}

function readSuggestion(raw: unknown): Suggestion | null {
  const r = record(raw);
  const title = text(r.title);
  const joined = text(r.artist);
  const [artist, ...others] = singersOf(joined, texts(r.otherArtists, 6), text(r.vocal));
  if (!title || !artist) return null;
  const genres = Array.isArray(r.genres) ? r.genres.map(text).filter(Boolean) : [];
  const out: Suggestion = { title, artist, language: text(r.language), genres };
  if (others.length) out.otherArtists = others;
  if (text(r.country)) out.country = text(r.country);
  if (/^(19|20)\d0s$/.test(text(r.decade))) out.decade = text(r.decade);
  if (VOCALS.includes(text(r.vocal))) out.vocal = text(r.vocal) as Vocal;
  if (typeof r.durationSec === 'number' && r.durationSec > 0) out.durationSec = Math.round(r.durationSec);
  if (texts(r.titleAliases, 6).length) out.titleAliases = texts(r.titleAliases, 6);
  const split = joined.split(out.vocal === 'duet' ? JOINED_IN_A_DUET : JOINED).length > 1;
  if (!split && texts(r.artistAliases, 6).length) out.artistAliases = texts(r.artistAliases, 6);
  return out;
}

export function parseSinger(raw: unknown): SingerName | null {
  const r = record(raw);
  const name = text(r.name);
  return name ? { name, aliases: texts(r.aliases, 6), language: text(r.language) } : null;
}

export function parseSuggestions(raw: unknown): Suggestion[] {
  return entries(raw).flatMap((entry) => readSuggestion(entry) ?? []);
}

export function parseIdentified(raw: unknown, videoCount: number): Identified[] {
  const used = new Set<number>();
  return entries(raw).flatMap((entry) => {
    const { index } = record(entry);
    const suggestion = readSuggestion(entry);
    if (!suggestion || typeof index !== 'number' || !Number.isInteger(index)) return [];
    if (index < 0 || index >= videoCount || used.has(index)) return [];
    used.add(index);
    return [{ index, suggestion }];
  });
}

export const suggestionKey = (s: { title: string; artist: string }): string =>
  `${normalizeArtist(s.artist)}|${normalizeTitle(s.title)}`;

const unique = (values: readonly string[]): string[] => {
  const seen = new Set<string>();
  return values.filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
};

// Every name a suggestion goes by, as keys: any singer spelling with any title spelling.
function allKeys(artists: readonly string[], titles: readonly string[]): string[] {
  return artists.flatMap((artist) => titles.map((title) => suggestionKey({ artist, title })));
}

const keysOf = (s: { title: string; artist: string; titleAliases?: string[]; artistAliases?: string[] }) =>
  allKeys([s.artist, ...(s.artistAliases ?? [])], [s.title, ...(s.titleAliases ?? [])]);

// The other names to save on the song, so guests find it whichever one they type.
export function songAliases(s: Suggestion): string[] {
  const main = [s.title.toLowerCase(), s.artist.toLowerCase()];
  return unique([...(s.artistAliases ?? []), ...(s.titleAliases ?? [])]).filter((a) => !main.includes(a.toLowerCase()));
}

// The singer under the spelling the library already uses, if it knows them by any name. The
// other names become aliases.
export function librarySinger(songs: readonly Song[], singer: { name: string; aliases: readonly string[] }) {
  const names = [singer.name, ...singer.aliases];
  const keys = new Set(names.map(normalizeArtist));
  const has = (n: string) => keys.has(normalizeArtist(n));
  const record = songs.flatMap(creditsOf).find((a) => has(a.name) || (a.aliases ?? []).some(has));
  const name = record?.name ?? songs.find((s) => (s.aliases ?? []).some(has))?.artist ?? singer.name;
  return { name, aliases: unique(names).filter((n) => n.toLowerCase() !== name.toLowerCase()) };
}

// The word karaoke uploads use in each language.
export function karaokeWord(language: string): string {
  if (/chinese|cantonese|mandarin/i.test(language)) return 'KTV';
  if (/japanese/i.test(language)) return 'カラオケ';
  if (/korean/i.test(language)) return '노래방';
  return 'karaoke';
}

export function karaokeQuery(artist: string, title: string, language: string): string {
  return [artist, title, karaokeWord(language)].filter(Boolean).join(' ');
}

// The suggestions worth searching for: not in the library, not already waiting, not repeated,
// under any of their names. Singer and tags take the spelling the library already uses. `known`
// counts what was left out.
export function newSuggestions<T extends Suggestion>(
  songs: readonly Song[],
  suggestions: readonly T[],
  waiting: readonly { title: string; artist: string; titleAliases?: string[]; artistAliases?: string[] }[] = [],
): { fresh: T[]; known: number } {
  const tags = suggestTags(songs);
  const seen = new Set([
    ...waiting.flatMap(keysOf),
    ...songs.flatMap((s) => {
      const singers = creditsOf(s).flatMap((a) => [a.name, ...(a.aliases ?? [])]);
      return allKeys([s.artist, ...singers, ...(s.aliases ?? [])], [s.title, ...(s.aliases ?? [])]);
    }),
  ]);
  const fresh: T[] = [];
  for (const s of suggestions) {
    const singer = librarySinger(songs, { name: s.artist, aliases: s.artistAliases ?? [] });
    const named: T = {
      ...s,
      artist: singer.name,
      language: canonicalTag(s.language, tags.languages),
      genres: canonicalTags(s.genres, tags.genres),
    };
    if (singer.aliases.length) named.artistAliases = singer.aliases;
    if (s.otherArtists) named.otherArtists = s.otherArtists.map((name) => librarySinger(songs, { name, aliases: [] }).name);
    const keys = [...keysOf(s), ...keysOf(named)];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    fresh.push(named);
  }
  return { fresh, known: suggestions.length - fresh.length };
}
