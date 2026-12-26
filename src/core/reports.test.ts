import { describe, expect, it } from 'vitest';
import { normalizeArtist } from './library';
import type { Song } from './model';
import { languageCounts, sameSingers, thinSpots } from './reports';

let n = 0;
const song = (artist: string, over: Partial<Song> = {}): Song => ({
  id: `id${++n}`, title: `t${n}`, artist, artistKey: normalizeArtist(artist), language: 'English', genres: [],
  durationSec: 200, channel: 'c', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0, ...over,
});
const many = (count: number, over: Partial<Song>) => Array.from({ length: count }, () => song('x', over));

describe('languageCounts', () => {
  it('counts live songs by language and voice, the biggest first', () => {
    const rows = languageCounts([
      song('a', { language: 'Tagalog', vocal: 'duet' }),
      song('b', { vocal: 'male' }),
      song('c'),
      song('d', { status: 'broken' }),
    ]);
    expect(rows).toEqual([
      { language: 'English', total: 2, male: 1, female: 0, duet: 0, group: 0, untagged: 1 },
      { language: 'Tagalog', total: 1, male: 0, female: 0, duet: 1, group: 0, untagged: 0 },
    ]);
  });
});

describe('thinSpots', () => {
  it('names languages with few songs, and big ones with few duets', () => {
    const spots = thinSpots(languageCounts([...many(12, { language: 'English', vocal: 'duet' }), ...many(10, { language: 'Tagalog' }), ...many(1, { language: 'Thai' })]));
    expect(spots).toEqual([
      { text: 'Only 0 Tagalog duets', ask: '10 Tagalog duets' },
      { text: 'Only 1 Thai song', ask: '10 popular Thai songs' },
    ]);
  });
});

describe('sameSingers', () => {
  it('groups spellings that differ only in spacing', () => {
    expect(sameSingers([song('G-Dragon'), song('GDragon'), song('Queen')])).toEqual([['G-Dragon', 'GDragon']]);
  });
  it('groups names that another song gives as an alias', () => {
    const groups = sameSingers([song('陳奕迅', { aliases: ['Eason Chan'] }), song('Eason Chan'), song('Queen')]);
    expect(groups).toEqual([['Eason Chan', '陳奕迅']]);
  });
  it('finds nothing in a tidy library', () => {
    expect(sameSingers([song('Queen'), song('Queen'), song('Abba')])).toEqual([]);
  });
});
