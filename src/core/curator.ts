// What the AI curator says, checked before Studio believes any of it. The AI proposes songs and
// their tags only: nothing here ever carries a video id or a link. Videos come from YouTube, and
// the AI can only point at one of them by its position in the list it was shown.

import { findExisting, normalizeArtist, normalizeTitle } from './library';
import type { Song, Vocal } from './model';
import { canonicalTag, canonicalTags, suggestTags } from './taxonomy';

export interface Suggestion {
  title: string;
  artist: string;
  language: string;
  genres: string[];
  country?: string;
  decade?: string;
  vocal?: Vocal;
  durationSec?: number; // the original recording's length: a hint for matching, never stored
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

const entries = (raw: unknown): unknown[] => {
  const { songs } = record(raw);
  return Array.isArray(songs) ? songs : [];
};

function readSuggestion(raw: unknown): Suggestion | null {
  const r = record(raw);
  const title = text(r.title);
  const artist = text(r.artist);
  if (!title || !artist) return null;
  const genres = Array.isArray(r.genres) ? r.genres.map(text).filter(Boolean) : [];
  const out: Suggestion = { title, artist, language: text(r.language), genres };
  if (text(r.country)) out.country = text(r.country);
  if (/^(19|20)\d0s$/.test(text(r.decade))) out.decade = text(r.decade);
  if (VOCALS.includes(text(r.vocal))) out.vocal = text(r.vocal) as Vocal;
  if (typeof r.durationSec === 'number' && r.durationSec > 0) out.durationSec = Math.round(r.durationSec);
  return out;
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

// The suggestions worth searching for: not in the library, not already waiting, not repeated.
// Singer and tags take the spelling the library already uses. `known` counts what was left out.
export function newSuggestions<T extends Suggestion>(
  songs: readonly Song[],
  suggestions: readonly T[],
  waiting: readonly { title: string; artist: string }[] = [],
): { fresh: T[]; known: number } {
  const tags = suggestTags(songs);
  const spellings = new Map(songs.map((s) => [s.artistKey, s.artist]));
  const seen = new Set(waiting.map(suggestionKey));
  const fresh: T[] = [];
  for (const s of suggestions) {
    const key = suggestionKey(s);
    if (seen.has(key) || findExisting(songs, { id: '', title: s.title, artist: s.artist })) continue;
    seen.add(key);
    fresh.push({
      ...s,
      artist: spellings.get(normalizeArtist(s.artist)) ?? s.artist,
      language: canonicalTag(s.language, tags.languages),
      genres: canonicalTags(s.genres, tags.genres),
    });
  }
  return { fresh, known: suggestions.length - fresh.length };
}
