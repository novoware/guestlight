import { canonicalTag, canonicalTags, suggestTags } from './taxonomy';
import type { Song } from './model';

describe('canonicalTag', () => {
  it('uses the spelling already known, whatever the capitals or spaces', () => {
    expect(canonicalTag('  tagalog ', ['English', 'Tagalog'])).toBe('Tagalog');
  });
  it('keeps a new tag as typed, tidied', () => {
    expect(canonicalTag('  Bossa Nova ', ['Pop'])).toBe('Bossa Nova');
  });
  it('gives nothing for an empty tag', () => {
    expect(canonicalTag('   ', ['Pop'])).toBe('');
  });
});

describe('canonicalTags', () => {
  it('drops empties and repeats, keeping the first of each', () => {
    expect(canonicalTags(['pop', 'POP', '', ' Rock'], ['Pop'])).toEqual(['Pop', 'Rock']);
  });
});

describe('suggestTags', () => {
  const song = (genres: string[], language: string): Song => ({
    id: 'x', title: 't', artist: 'a', artistKey: 'a', language, genres, durationSec: 1, channel: 'c', addedAt: 0,
    addedBy: 'host', status: 'live', refreshedAt: 0,
  });

  it('offers the built-in tags plus whatever the library already uses, with no repeats', () => {
    const tags = suggestTags([song(['Pop', 'Bossa Nova'], 'Esperanto')]);
    expect(tags.genres).toContain('Rock'); // built in
    expect(tags.genres).toContain('Bossa Nova'); // from the library
    expect(tags.genres.filter((g) => g === 'Pop')).toHaveLength(1);
    expect(tags.languages).toContain('English');
    expect(tags.languages).toContain('Esperanto');
  });

  it('sorts the suggestions', () => {
    const { genres } = suggestTags([]);
    expect(genres).toEqual([...genres].sort((a, b) => a.localeCompare(b)));
  });
});
