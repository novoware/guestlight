// @vitest-environment node
import {
  decadeLabel,
  describeItem,
  facets,
  filterSongs,
  findDuplicates,
  findExisting,
  groupByLetter,
  isStale,
  letterOf,
  normalizeArtist,
  normalizeTitle,
  searchSongs,
  singerProfile,
  sortByTitle,
} from './library';
import { COUNTRIES, flagOf, initialsOf } from './countries';
import type { Song, SongList } from './model';

let n = 0;
function song(over: Partial<Song> & Pick<Song, 'title' | 'artist'>): Song {
  n++;
  return {
    id: `id${n}`.padEnd(11, 'x'),
    artistKey: normalizeArtist(over.artist),
    language: 'English',
    genres: ['Pop'],
    durationSec: 200,
    channel: 'Karaoke Co',
    addedAt: 0,
    addedBy: 'host',
    status: 'live',
    refreshedAt: 0,
    ...over,
  };
}

describe('normalizeArtist', () => {
  it.each([
    ['Beyoncé', 'beyonce'],
    ['BEYONCE', 'beyonce'],
    ['Mötley Crüe', 'motley crue'],
    ['The Beatles', 'beatles'],
    ['the beatles', 'beatles'],
    ['Queen feat. David Bowie', 'queen'],
    ['Queen (feat. David Bowie)', 'queen'],
    ['Queen ft David Bowie', 'queen'],
    ['Queen featuring David Bowie', 'queen'],
    ['Queen & David Bowie', 'queen and david bowie'],
    ["Guns N' Roses", 'guns n roses'],
    ['Guns N’ Roses', 'guns n roses'],
    ['AC/DC', 'ac dc'],
    ['  Lady   Gaga ', 'lady gaga'],
    ['The The', 'the'],
    ['Soft Cell', 'soft cell'],
    ['방탄소년단', '방탄소년단'],
    ['がくぽ', 'がくぽ'],
    ['周杰伦', '周杰伦'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeArtist(input)).toBe(expected);
  });

  it('keeps Japanese voiced marks so が and か stay different', () => {
    expect(normalizeArtist('が')).not.toBe(normalizeArtist('か'));
  });

  it('is idempotent', () => {
    for (const name of ['Beyoncé', 'The Beatles', 'Queen feat. X', "Guns N' Roses", '방탄소년단']) {
      expect(normalizeArtist(normalizeArtist(name))).toBe(normalizeArtist(name));
    }
  });
});

describe('normalizeTitle', () => {
  it.each([
    ['Bohemian Rhapsody', 'bohemian rhapsody'],
    ['Bohemian Rhapsody (Karaoke Version)', 'bohemian rhapsody'],
    ['Bohemian Rhapsody [Karaoke]', 'bohemian rhapsody'],
    ['Bohemian Rhapsody - Karaoke', 'bohemian rhapsody'],
    ['Bohemian Rhapsody (Karaoke) [With Lyrics]', 'bohemian rhapsody'],
    ["Don't Stop Believin'", 'dont stop believin'],
    ["(I Can't Get No) Satisfaction", 'i cant get no satisfaction'],
    ['Halo (Live)', 'halo live'],
    ['Señorita', 'senorita'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeTitle(input)).toBe(expected);
  });
});

describe('decadeLabel', () => {
  it('names the decade of a year', () => {
    expect(decadeLabel(1985)).toBe('1980s');
    expect(decadeLabel(2000)).toBe('2000s');
    expect(decadeLabel(2019)).toBe('2010s');
  });
  it('gives nothing for years that cannot be right', () => {
    expect(decadeLabel(Number.NaN)).toBeUndefined();
    expect(decadeLabel(1850)).toBeUndefined();
    expect(decadeLabel(2150)).toBeUndefined();
    expect(decadeLabel(1985.5)).toBeUndefined();
  });
});

describe('filterSongs', () => {
  const songs = [
    song({ title: 'Bohemian Rhapsody', artist: 'Queen', decade: '1970s', genres: ['Rock'], vocal: 'group' }),
    song({ title: 'Under Pressure', artist: 'Queen', decade: '1980s', genres: ['Rock'], vocal: 'duet' }),
    song({ title: 'Halo', artist: 'Beyoncé', decade: '2000s', vocal: 'female', aliases: ['Queen B'] }),
    song({
      title: 'Kahit Maputi Na Ang Buhok Ko',
      artist: 'Rey Valera',
      language: 'Tagalog',
      genres: ['OPM', 'Ballad'],
      decade: '1980s',
      vocal: 'male',
    }),
    song({
      title: 'Ikaw',
      artist: 'Yeng Constantino',
      language: 'Tagalog',
      genres: ['OPM'],
      decade: '2000s',
      vocal: 'duet',
    }),
    song({ title: 'Broken Song', artist: 'Queen', decade: '1970s', genres: ['Rock'], status: 'broken' }),
  ];

  it('returns every live song when there is no filter, and never shows broken ones', () => {
    const result = filterSongs(songs, {});
    expect(result).toHaveLength(5);
    expect(result.some((s) => s.status === 'broken')).toBe(false);
  });

  it('filters by singer, ignoring accents and case', () => {
    expect(filterSongs(songs, { artist: 'Beyonce' }).map((s) => s.title)).toEqual(['Halo']);
    expect(filterSongs(songs, { artist: 'BEYONCÉ' }).map((s) => s.title)).toEqual(['Halo']);
    expect(filterSongs(songs, { artist: 'The Queen' })).toHaveLength(2); // "The" is ignored
    expect(filterSongs(songs, { artist: 'Quee' })).toEqual([]);
  });

  it('matches a singer through aliases', () => {
    expect(filterSongs(songs, { artist: 'Queen B' }).map((s) => s.title)).toEqual(['Halo']);
  });

  it('filters by language, genre, decade and vocal', () => {
    expect(filterSongs(songs, { language: 'Tagalog' })).toHaveLength(2);
    expect(filterSongs(songs, { genre: 'OPM' })).toHaveLength(2);
    expect(filterSongs(songs, { genre: 'Ballad' })).toHaveLength(1);
    expect(filterSongs(songs, { decade: '1980s' })).toHaveLength(2);
    expect(filterSongs(songs, { vocal: 'duet' })).toHaveLength(2);
  });

  it('combines filters: Tagalog + 2000s + duet', () => {
    const result = filterSongs(songs, { language: 'Tagalog', decade: '2000s', vocal: 'duet' });
    expect(result.map((s) => s.title)).toEqual(['Ikaw']);
  });

  it('returns nothing when filters do not overlap', () => {
    expect(filterSongs(songs, { language: 'Tagalog', genre: 'Rock' })).toEqual([]);
  });

  it("filters by the host's lists, in list order", () => {
    const lists: SongList[] = [
      { id: 'slow', name: 'Slow dance', songIds: [songs[3]!.id, songs[2]!.id, songs[5]!.id, 'gone'] },
    ];
    const result = filterSongs(songs, { listId: 'slow' }, lists);
    expect(result.map((s) => s.title)).toEqual(['Kahit Maputi Na Ang Buhok Ko', 'Halo']);
    expect(filterSongs(songs, { listId: 'missing' }, lists)).toEqual([]);
  });

  it('does not change the input', () => {
    const copy = [...songs];
    filterSongs(songs, { language: 'Tagalog' });
    expect(songs).toEqual(copy);
  });
});

describe('facets', () => {
  const songs = [
    song({ title: 'A', artist: 'Queen', decade: '1980s', genres: ['Rock', 'Pop'], vocal: 'group' }),
    song({ title: 'B', artist: 'queen', decade: '1980s', genres: ['Rock'], vocal: 'group' }),
    song({ title: 'C', artist: 'Beyoncé', decade: '2000s', genres: ['Pop'], vocal: 'female' }),
    song({ title: 'D', artist: 'Rey Valera', language: 'Tagalog', genres: ['OPM'] }),
    song({ title: 'E', artist: 'Queen', genres: ['Rock'], status: 'broken' }),
  ];

  it('counts live songs per singer under one name, most songs first', () => {
    expect(facets(songs).artists).toEqual([
      { key: 'queen', label: 'Queen', count: 2 },
      { key: 'beyonce', label: 'Beyoncé', count: 1 },
      { key: 'rey valera', label: 'Rey Valera', count: 1 },
    ]);
  });

  it('counts languages, genres (a song can have several), decades and vocals', () => {
    const f = facets(songs);
    expect(f.languages).toEqual([
      { key: 'English', label: 'English', count: 3 },
      { key: 'Tagalog', label: 'Tagalog', count: 1 },
    ]);
    expect(f.genres.map((g) => [g.key, g.count])).toEqual([
      ['Pop', 2],
      ['Rock', 2],
      ['OPM', 1],
    ]);
    expect(f.decades.map((d) => [d.key, d.count])).toEqual([
      ['2000s', 1],
      ['1980s', 2],
    ]); // newest first, not by count
    expect(f.vocals.map((v) => [v.key, v.count])).toEqual([
      ['group', 2],
      ['female', 1],
    ]);
  });

  it('is empty for an empty library', () => {
    expect(facets([])).toEqual({ artists: [], languages: [], countries: [], genres: [], decades: [], vocals: [] });
  });

  it('shows what is left after other filters when given a filtered list', () => {
    const tagalog = facets(filterSongs(songs, { language: 'Tagalog' }));
    expect(tagalog.artists.map((a) => a.label)).toEqual(['Rey Valera']);
  });
});

describe('duplicates', () => {
  const a = song({ title: 'Bohemian Rhapsody', artist: 'Queen' });
  const b = song({ title: 'Bohemian Rhapsody (Karaoke Version)', artist: 'QUEEN' });
  const c = song({ title: 'Halo', artist: 'Beyoncé' });
  const d = song({ title: 'Halo', artist: 'Beyonce' });
  const e = song({ title: 'Under Pressure', artist: 'Queen' });

  it('groups songs with the same singer and title', () => {
    const groups = findDuplicates([a, b, c, d, e]);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.map((s) => s.id).sort())).toEqual(
      [[a.id, b.id].sort(), [c.id, d.id].sort()],
    );
  });

  it('finds nothing in a clean library', () => {
    expect(findDuplicates([a, c, e])).toEqual([]);
  });

  it('does not treat a live version as a duplicate of the studio one', () => {
    const live = song({ title: 'Halo (Live)', artist: 'Beyoncé' });
    expect(findDuplicates([c, live])).toEqual([]);
  });

  it('finds an existing song for a candidate by video ID or by singer and title', () => {
    const songs = [a, c];
    expect(findExisting(songs, { id: a.id, title: 'Anything', artist: 'Anyone' })).toBe(a);
    expect(findExisting(songs, { id: 'zzzzzzzzzzz', title: 'Halo - Karaoke', artist: 'beyonce' })).toBe(c);
    expect(findExisting(songs, { id: 'zzzzzzzzzzz', title: 'Single Ladies', artist: 'Beyoncé' })).toBeUndefined();
  });
});

describe('isStale', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = 100 * DAY;

  it('keeps data fresh for 30 days after it was refreshed', () => {
    expect(isStale(song({ title: 'A', artist: 'B', refreshedAt: now - 29 * DAY }), now)).toBe(false);
    expect(isStale(song({ title: 'A', artist: 'B', refreshedAt: now - 30 * DAY }), now)).toBe(false);
  });

  it('is stale after 30 days', () => {
    expect(isStale(song({ title: 'A', artist: 'B', refreshedAt: now - 30 * DAY - 1 }), now)).toBe(true);
  });
});

describe('describeItem', () => {
  const halo = song({ title: 'Halo', artist: 'Beyoncé' });
  const byId = new Map([[halo.id, halo]]);

  it('names a library song from the library', () => {
    expect(describeItem({ songId: halo.id, source: 'library' }, byId)).toEqual({ title: 'Halo', artist: 'Beyoncé' });
  });

  it('names a link song from the data saved with it', () => {
    const meta = { title: 'Some Song', channel: 'Karaoke Co', durationSec: 200 };
    expect(describeItem({ songId: 'x', source: 'link', meta }, byId)).toEqual({ title: 'Some Song', artist: 'Karaoke Co' });
  });

  it('copes with a song that is no longer in the library', () => {
    expect(describeItem({ songId: 'gone', source: 'library' }, byId)).toEqual({ title: 'Unknown song', artist: '' });
  });
});

describe('searchSongs', () => {
  const songs = [
    song({ title: 'Bohemian Rhapsody', artist: 'Queen' }),
    song({ title: 'Halo', artist: 'Beyoncé', aliases: ['Beyonce Knowles'] }),
    song({ title: 'Ikaw', artist: 'Yeng Constantino', language: 'Tagalog' }),
    song({ title: 'Old Song', artist: 'Someone', status: 'broken' }),
  ];
  const titles = (q: string) => searchSongs(songs, q).map((s) => s.title);

  it('finds a song from part of its title, ignoring case', () => {
    expect(titles('bohem')).toEqual(['Bohemian Rhapsody']);
    expect(titles('BOHEMIAN')).toEqual(['Bohemian Rhapsody']);
  });

  it('matches the singer, an alias and the language, ignoring accents', () => {
    expect(titles('queen')).toEqual(['Bohemian Rhapsody']);
    expect(titles('beyonce')).toEqual(['Halo']);
    expect(titles('knowles')).toEqual(['Halo']);
    expect(titles('tagalog')).toEqual(['Ikaw']);
  });

  it('needs every word to match, in any order', () => {
    expect(titles('queen rhapsody')).toEqual(['Bohemian Rhapsody']);
    expect(titles('rhapsody halo')).toEqual([]);
  });

  it('gives everything live for an empty search and never shows broken songs', () => {
    expect(titles('')).toEqual(['Bohemian Rhapsody', 'Halo', 'Ikaw']);
    expect(titles('old song')).toEqual([]);
  });
});

describe('decades are listed newest first', () => {
  it('sorts the Decade options in reverse chronological order, whatever the counts', () => {
    const songs = [
      song({ title: 'a', artist: 'x', decade: '1980s' }),
      song({ title: 'b', artist: 'x', decade: '1980s' }),
      song({ title: 'c', artist: 'x', decade: '2000s' }),
      song({ title: 'd', artist: 'x', decade: '1960s' }),
      song({ title: 'e', artist: 'x', decade: '2010s' }),
    ];
    expect(facets(songs).decades.map((d) => d.key)).toEqual(['2010s', '2000s', '1980s', '1960s']);
  });
});

describe('country', () => {
  const songs = [
    song({ title: 'a', artist: 'ABBA', country: 'Sweden' }),
    song({ title: 'b', artist: 'Teresa Teng', country: 'Taiwan' }),
    song({ title: 'c', artist: 'Jacky Cheung', country: 'Hong Kong' }),
    song({ title: 'd', artist: 'Faye Wong', country: 'China' }),
    song({ title: 'e', artist: 'Jay Chou', country: 'Taiwan' }),
    song({ title: 'f', artist: 'Mystery' }),
  ];

  it('filters by country, keeping Taiwan, Hong Kong and China apart', () => {
    expect(filterSongs(songs, { country: 'Taiwan' }).map((s) => s.title)).toEqual(['b', 'e']);
    expect(filterSongs(songs, { country: 'Hong Kong' }).map((s) => s.title)).toEqual(['c']);
    expect(filterSongs(songs, { country: 'China' }).map((s) => s.title)).toEqual(['d']);
  });

  it('counts the countries, most songs first, and skips songs with none', () => {
    expect(facets(songs).countries).toEqual([
      { key: 'Taiwan', label: 'Taiwan', count: 2 },
      { key: 'China', label: 'China', count: 1 },
      { key: 'Hong Kong', label: 'Hong Kong', count: 1 },
      { key: 'Sweden', label: 'Sweden', count: 1 },
    ]);
  });

  it('finds songs by their country in search too', () => {
    expect(searchSongs(songs, 'taiwan').map((s) => s.title)).toEqual(['b', 'e']);
  });

  it('gives each known country a flag and a fallback for others', () => {
    expect(flagOf('Taiwan')).toBe('🇹🇼');
    expect(flagOf('Hong Kong')).toBe('🇭🇰');
    expect(flagOf('Macau')).toBe('🇲🇴');
    expect(flagOf('China')).toBe('🇨🇳');
    expect(flagOf('United States')).toBe('🇺🇸');
    expect(flagOf('Narnia')).toBe('🌍');
    expect(COUNTRIES).toEqual(expect.arrayContaining(['Taiwan', 'Hong Kong', 'Macau', 'China']));
  });
});

describe('initialsOf', () => {
  it.each([
    ['Queen', 'Q'],
    ['Neil Diamond', 'ND'],
    ['The Carpenters', 'C'],
    ['周杰倫', '周'],
    ['', '?'],
  ])('%s -> %s', (name, initials) => expect(initialsOf(name)).toBe(initials));
});

describe('sorting songs by title', () => {
  const titles = (list: Song[]) => list.map((s) => s.title);
  const make = (...ts: string[]) => ts.map((title) => song({ title, artist: 'x' }));

  it('sorts alphabetically, ignoring case and accents', () => {
    expect(titles(sortByTitle(make('zebra', 'Éclair', 'apple', 'Banana')))).toEqual(['apple', 'Banana', 'Éclair', 'zebra']);
  });

  it('puts titles that start with a number or a non-Latin letter after Z, and ignores leading quotes', () => {
    expect(titles(sortByTitle(make('7 Rings', '"Heroes"', 'Zoo', '愛如潮水', '(Everything I Do)')))).toEqual([
      '(Everything I Do)',
      '"Heroes"',
      'Zoo',
      '7 Rings',
      '愛如潮水',
    ]);
  });

  it('does not change the list it is given', () => {
    const list = make('b', 'a');
    sortByTitle(list);
    expect(titles(list)).toEqual(['b', 'a']);
  });

  it('names the letter a title is filed under', () => {
    expect(letterOf('Bohemian Rhapsody')).toBe('B');
    expect(letterOf('éclair')).toBe('E');
    expect(letterOf('"Heroes"')).toBe('H');
    expect(letterOf('7 Rings')).toBe('#');
    expect(letterOf('愛如潮水')).toBe('#');
  });

  it('groups sorted songs by letter, with # last', () => {
    const groups = groupByLetter(sortByTitle(make('Beta', 'alpha', 'Apex', '9 to 5', 'Charlie')));
    expect(groups.map((g) => [g.letter, titles(g.songs)])).toEqual([
      ['A', ['alpha', 'Apex']],
      ['B', ['Beta']],
      ['C', ['Charlie']],
      ['#', ['9 to 5']],
    ]);
  });
});

describe('singerProfile', () => {
  const mk = (id: string, artist: string, extra: Partial<Song> = {}): Song => ({
    id, title: id, artist, artistKey: normalizeArtist(artist), language: 'English', genres: [], durationSec: 1,
    channel: 'c', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0, ...extra,
  });

  it('gives the country and voice the singer\'s other songs already have', () => {
    const songs = [mk('a', 'Queen', { country: 'United Kingdom', vocal: 'group' }), mk('b', 'Abba', { vocal: 'group' })];
    expect(singerProfile(songs, 'Queen')).toEqual({ country: 'United Kingdom', vocal: 'group' });
  });
  it('matches the singer however the name is spelled', () => {
    expect(singerProfile([mk('a', 'The Beatles', { vocal: 'group' })], 'beatles')).toEqual({ vocal: 'group' });
  });
  it('takes the most common voice, and the first when tied', () => {
    const songs = [mk('a', 'X', { vocal: 'male' }), mk('b', 'X', { vocal: 'duet' }), mk('c', 'X', { vocal: 'duet' })];
    expect(singerProfile(songs, 'X')).toEqual({ vocal: 'duet' });
    expect(singerProfile([mk('a', 'X', { vocal: 'male' }), mk('b', 'X', { vocal: 'duet' })], 'X')).toEqual({ vocal: 'male' });
  });
  it('gives nothing for an unknown singer, a blank name, or a singer with nothing set', () => {
    expect(singerProfile([mk('a', 'Queen')], 'Queen')).toEqual({});
    expect(singerProfile([mk('a', 'Queen', { vocal: 'group' })], 'Nobody')).toEqual({});
    expect(singerProfile([mk('a', 'Queen', { vocal: 'group' })], '  ')).toEqual({});
  });
});

describe('findDuplicates with other names', () => {
  const make = (id: string, title: string, artist: string, aliases?: string[]) => ({
    id, title, artist, artistKey: normalizeArtist(artist), language: 'Cantonese', genres: [], durationSec: 1, channel: 'c',
    addedAt: 0, addedBy: 'host' as const, status: 'live' as const, refreshedAt: 0, ...(aliases ? { aliases } : {}),
  });

  it('matches a song filed under the singer’s and title’s other names', () => {
    const songs = [make('a', '十年', '陳奕迅', ['Eason Chan', 'Ten Years']), make('b', 'Ten Years', 'Eason Chan')];
    expect(findDuplicates(songs)).toHaveLength(1);
  });

  it('does not match two songs just because they share the singer’s alias', () => {
    const songs = [make('a', '十年', '陳奕迅', ['Eason Chan']), make('b', '浮誇', '陳奕迅', ['Eason Chan'])];
    expect(findDuplicates(songs)).toEqual([]);
  });
});
