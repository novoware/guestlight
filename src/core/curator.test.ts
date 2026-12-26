import { describe, expect, it } from 'vitest';
import { newSuggestions, parseIdentified, parseSuggestions, type Suggestion } from './curator';
import type { Song } from './model';

const suggestion = (over: Partial<Suggestion> = {}): Suggestion => ({
  title: 'Somebody To Love',
  artist: 'Queen',
  language: 'English',
  genres: ['Rock'],
  ...over,
});

const song = (title: string, artist: string): Song => ({
  id: 'abcdefghijk', title, artist, artistKey: artist.toLowerCase(), language: 'English', genres: [],
  durationSec: 200, channel: 'c', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0,
});

describe('parseSuggestions', () => {
  it('reads a list of songs', () => {
    const raw = { songs: [{ ...suggestion(), decade: '1970s', vocal: 'male', country: 'United Kingdom', durationSec: 296 }] };
    expect(parseSuggestions(raw)).toEqual([
      suggestion({ decade: '1970s', vocal: 'male', country: 'United Kingdom', durationSec: 296 }),
    ]);
  });

  it('drops entries with no title or singer', () => {
    expect(parseSuggestions({ songs: [{ title: ' ', artist: 'Queen' }, { title: 'x' }, null, 'y'] })).toEqual([]);
  });

  it('drops fields it cannot trust and keeps the song', () => {
    const [read] = parseSuggestions({
      songs: [{ title: ' Hello ', artist: 'Adele', language: 7, genres: ['Pop', 3], decade: 'the 80s', vocal: 'alto', durationSec: -1 }],
    });
    expect(read).toEqual({ title: 'Hello', artist: 'Adele', language: '', genres: ['Pop'] });
  });

  it('never carries a video id or link, whatever the AI sends', () => {
    const [read] = parseSuggestions({ songs: [{ ...suggestion(), id: 'dQw4w9WgXcQ', videoId: 'x', url: 'https://youtu.be/x' }] });
    expect(Object.keys(read!).sort()).toEqual(['artist', 'genres', 'language', 'title']);
  });

  it('gives nothing for an answer of the wrong shape', () => {
    for (const raw of [null, undefined, 'text', 4, {}, { songs: 'no' }]) expect(parseSuggestions(raw)).toEqual([]);
  });
});

describe('newSuggestions', () => {
  it('leaves out songs already in the library, ignoring accents and karaoke wording', () => {
    const { fresh, known } = newSuggestions([song('Halo (Karaoke Version)', 'Beyonce')], [
      suggestion({ title: 'Halo', artist: 'Beyoncé' }),
      suggestion(),
    ]);
    expect(fresh.map((s) => s.title)).toEqual(['Somebody To Love']);
    expect(known).toBe(1);
  });

  it('leaves out repeats within the answer and against what is already waiting', () => {
    const { fresh, known } = newSuggestions(
      [],
      [suggestion(), suggestion({ artist: 'QUEEN' }), suggestion({ title: 'Flash' })],
      [{ title: 'flash', artist: 'Queen' }],
    );
    expect(fresh).toHaveLength(1);
    expect(known).toBe(2);
  });

  it('keeps the library spelling of tags and singers', () => {
    const library = [{ ...song('Other', 'Queen'), genres: ['Glam Rock'] }];
    const { fresh } = newSuggestions(library, [suggestion({ artist: 'queen', language: 'english', genres: ['glam rock', 'ROCK'] })]);
    expect(fresh[0]).toMatchObject({ artist: 'Queen', language: 'English', genres: ['Glam Rock', 'Rock'] });
  });
});

describe('parseIdentified', () => {
  const entry = (index: unknown, over: Partial<Suggestion> = {}) => ({ index, ...suggestion(over) });

  it('ties each song to the position of the video it was read from', () => {
    expect(parseIdentified({ songs: [entry(2)] }, 3)).toEqual([{ index: 2, suggestion: suggestion() }]);
  });

  it('drops positions that were never offered or are used twice', () => {
    const raw = { songs: [entry(-1), entry(3), entry(1.5), entry('0'), entry(0), entry(0, { title: 'Flash' })] };
    expect(parseIdentified(raw, 3)).toEqual([{ index: 0, suggestion: suggestion() }]);
  });
});
