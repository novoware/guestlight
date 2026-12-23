// The tag vocabulary. Tags are free text underneath, but Studio nudges toward one spelling per
// tag so "Tagalog" never splits into "tagalog" and "Filipino" by accident. The suggestions are
// a built-in list plus whatever the library already uses. (A stored, host-extendable vocabulary
// can come later; today the library itself is the extension.)

import type { Song } from './model';

export const DEFAULT_GENRES: readonly string[] = [
  'Ballad', 'C-pop', 'Classical', 'Country', 'Dance', 'Disco', 'Folk', 'Hip-hop', 'Holiday', 'J-pop', 'Jazz', 'K-pop',
  'Latin', 'Metal', 'Musical', 'OPM', 'Pop', 'R&B', 'Reggae', 'Rock', 'Soul',
];

export const DEFAULT_LANGUAGES: readonly string[] = [
  'Arabic', 'Cantonese', 'Chinese', 'English', 'French', 'German', 'Hindi', 'Indonesian', 'Italian', 'Japanese', 'Korean',
  'Portuguese', 'Spanish', 'Tagalog', 'Thai', 'Vietnamese',
];

// The spelling to store for a typed tag: the one already known (matched ignoring capitals and
// extra spaces), or the typed tag tidied. Empty in, empty out.
export function canonicalTag(value: string, known: readonly string[]): string {
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text) return '';
  const lower = text.toLowerCase();
  return known.find((k) => k.toLowerCase() === lower) ?? text;
}

// Several tags at once: tidied, empties dropped, repeats dropped (the first of each is kept).
export function canonicalTags(values: readonly string[], known: readonly string[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    const tag = canonicalTag(v, known);
    if (tag && !out.some((o) => o.toLowerCase() === tag.toLowerCase())) out.push(tag);
  }
  return out;
}

const sortedUnique = (values: readonly string[]) =>
  canonicalTags(values, []).sort((a, b) => a.localeCompare(b));

export interface TagSuggestions {
  genres: string[];
  languages: string[];
}

export function suggestTags(songs: readonly Song[]): TagSuggestions {
  return {
    genres: sortedUnique([...DEFAULT_GENRES, ...songs.flatMap((s) => s.genres)]),
    languages: sortedUnique([...DEFAULT_LANGUAGES, ...songs.map((s) => s.language)]),
  };
}
