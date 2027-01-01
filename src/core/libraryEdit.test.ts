import {
  addSong, addToList, bulkEdit, createList, deleteList, mergeSingers, setSingerPhoto, moveInList, removeFromList, removeSongs,
  renameList, replaceSong, sameLibrary, updateArtist, updateSong, type LibraryData,
} from './libraryEdit';
import { normalizeArtist } from './library';
import type { Song } from './model';

const song = (id: string, title: string, artist: string, extra: Partial<Song> = {}): Song => ({
  id, title, artist, artistKey: normalizeArtist(artist), language: 'English', genres: ['Pop'], durationSec: 200,
  channel: 'Karaoke Co', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: 1, ...extra,
});
const lib = (): LibraryData => ({
  songs: [song('a', 'Alpha', 'The Beatles'), song('b', 'Bravo', 'Beatles'), song('c', 'Charlie', 'Queen', { country: 'United Kingdom', vocal: 'group' })],
  lists: [{ id: 'l1', name: 'Favorites', songIds: ['a', 'c'] }],
});
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r)}`);
  return (r as unknown as { library: LibraryData }).library;
};

describe('addSong', () => {
  it('appends a new song and leaves the original untouched', () => {
    const before = lib();
    const after = ok(addSong(before, song('d', 'Delta', 'ABBA')));
    expect(after.songs.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(before.songs).toHaveLength(3);
  });

  it('refuses the same video, and the same singer and title under another video', () => {
    expect(addSong(lib(), song('a', 'Whatever', 'Whoever'))).toEqual({ ok: false, error: 'duplicate', existingId: 'a' });
    expect(addSong(lib(), song('z', 'Alpha (Karaoke Version)', 'Beatles'))).toEqual({ ok: false, error: 'duplicate', existingId: 'a' });
  });

  it('gives a duet both singers, reusing the ones it knows', () => {
    const added = ok(addSong(lib(), song('d', 'Delta', 'ABBA'), [], ['queen', ' '])).songs[3]!;
    expect(added).toMatchObject({ artist: 'ABBA & Queen', artistIds: ['abba', 'queen'] });
  });

  it('refuses a song with no title or no singer', () => {
    expect(addSong(lib(), song('d', '  ', 'ABBA'))).toEqual({ ok: false, error: 'empty-title' });
    expect(addSong(lib(), song('d', 'Delta', ''))).toEqual({ ok: false, error: 'empty-artist' });
  });

  it('tidies the tags it is given: trimmed, no repeats, the spelling the library already uses', () => {
    const after = ok(addSong(lib(), song('d', 'Delta', 'ABBA', { genres: [' pop ', 'POP', 'Disco', ''], language: 'english' })));
    const added = after.songs[3]!;
    expect(added.genres).toEqual(['Pop', 'Disco']);
    expect(added.language).toBe('English');
  });
});

describe('updateSong', () => {
  it('changes the title and keeps the rest', () => {
    const after = ok(updateSong(lib(), 'a', { title: 'Alpha Remastered' }));
    expect(after.songs[0]).toMatchObject({ id: 'a', title: 'Alpha Remastered', artist: 'The Beatles', genres: ['Pop'] });
  });

  it('works out the singer key again when the singer changes', () => {
    const after = ok(updateSong(lib(), 'a', { artist: 'Béyoncé' }));
    expect(after.songs[0]).toMatchObject({ artist: 'Béyoncé', artistKey: 'beyonce' });
  });

  it('clears an optional field with null, and leaves no empty key behind', () => {
    const after = ok(updateSong(lib(), 'c', { country: null, vocal: null }));
    expect('country' in after.songs[2]!).toBe(false);
    expect('vocal' in after.songs[2]!).toBe(false);
  });

  it('refuses an empty title or singer, and an unknown song', () => {
    expect(updateSong(lib(), 'a', { title: ' ' })).toEqual({ ok: false, error: 'empty-title' });
    expect(updateSong(lib(), 'a', { artist: '' })).toEqual({ ok: false, error: 'empty-artist' });
    expect(updateSong(lib(), 'nope', { title: 'x' })).toEqual({ ok: false, error: 'not-found' });
  });

  it('lets a broken song be put back to live', () => {
    const broken = ok(updateSong(lib(), 'a', { status: 'broken' }));
    expect(broken.songs[0]!.status).toBe('broken');
    expect(ok(updateSong(broken, 'a', { status: 'live' })).songs[0]!.status).toBe('live');
  });
});

describe('bulkEdit', () => {
  it('sets one field on many songs and leaves the others alone', () => {
    const after = ok(bulkEdit(lib(), ['a', 'b'], { language: 'Tagalog', vocal: 'duet' }));
    expect(after.songs.map((s) => [s.language, s.vocal])).toEqual([['Tagalog', 'duet'], ['Tagalog', 'duet'], ['English', 'group']]);
  });

  it('adds and removes genres without disturbing the rest', () => {
    const after = ok(bulkEdit(lib(), ['a', 'b', 'c'], { addGenres: ['Rock', 'pop'], removeGenres: ['Disco'] }));
    expect(after.songs.map((s) => s.genres)).toEqual([['Pop', 'Rock'], ['Pop', 'Rock'], ['Pop', 'Rock']]);
    const removed = ok(bulkEdit(after, ['a'], { removeGenres: ['rock'] }));
    expect(removed.songs[0]!.genres).toEqual(['Pop']);
  });

  it('refuses an empty selection or an id that is not in the library, changing nothing', () => {
    expect(bulkEdit(lib(), [], { language: 'x' })).toEqual({ ok: false, error: 'nothing-selected' });
    expect(bulkEdit(lib(), ['a', 'ghost'], { language: 'x' })).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('removeSongs', () => {
  it('deletes songs and takes them out of every list', () => {
    const after = ok(removeSongs(lib(), ['a']));
    expect(after.songs.map((s) => s.id)).toEqual(['b', 'c']);
    expect(after.lists[0]!.songIds).toEqual(['c']);
  });

  it('refuses an empty selection', () => {
    expect(removeSongs(lib(), [])).toEqual({ ok: false, error: 'nothing-selected' });
  });
});

describe('replaceSong', () => {
  it('puts the new song where the old one was and keeps it in the same lists', () => {
    const after = ok(replaceSong(lib(), 'a', song('n', 'Alpha', 'The Beatles', { channel: 'New Co' })));
    expect(after.songs.map((s) => s.id)).toEqual(['n', 'b', 'c']);
    expect(after.lists[0]!.songIds).toEqual(['n', 'c']);
  });

  it('accepts the same singer and title, because it is the song being replaced', () => {
    expect(replaceSong(lib(), 'a', song('n', 'Alpha (Karaoke Version)', 'Beatles')).ok).toBe(true);
  });

  it('refuses a replacement that is already another song in the library', () => {
    expect(replaceSong(lib(), 'a', song('b', 'Whatever', 'Whoever'))).toEqual({ ok: false, error: 'duplicate', existingId: 'b' });
    expect(replaceSong(lib(), 'a', song('n', 'Bravo', 'Beatles'))).toEqual({ ok: false, error: 'duplicate', existingId: 'b' });
  });

  it('refuses a song that is not in the library, and a replacement with no title', () => {
    expect(replaceSong(lib(), 'zzz', song('n', 'N', 'N'))).toEqual({ ok: false, error: 'not-found' });
    expect(replaceSong(lib(), 'a', song('n', ' ', 'N'))).toEqual({ ok: false, error: 'empty-title' });
  });

  it('does not list the song twice when the list already had the replacement', () => {
    const before = lib();
    before.lists[0]!.songIds = ['a', 'n'];
    expect(ok(replaceSong(before, 'a', song('n', 'Alpha', 'Beatles'))).lists[0]!.songIds).toEqual(['n']);
  });
});

describe('mergeSingers', () => {
  it('files several spellings under one name', () => {
    const after = ok(mergeSingers(lib(), ['the beatles', 'beatles'].map(normalizeArtist), 'The Beatles'));
    expect(after.songs.map((s) => [s.artist, s.artistKey])).toEqual([['The Beatles', 'beatles'], ['The Beatles', 'beatles'], ['Queen', 'queen']]);
  });

  it('refuses an empty name, or keys that match no song', () => {
    expect(mergeSingers(lib(), ['queen'], ' ')).toEqual({ ok: false, error: 'empty-artist' });
    expect(mergeSingers(lib(), ['nobody'], 'Someone')).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('lists', () => {
  it('creates a list with a trimmed name', () => {
    const after = ok(createList(lib(), '  Duets  ', 'l2'));
    expect(after.lists[1]).toEqual({ id: 'l2', name: 'Duets', songIds: [] });
  });

  it('refuses an empty name or one that is already used, in any capitals', () => {
    expect(createList(lib(), ' ', 'l2')).toEqual({ ok: false, error: 'empty-name' });
    expect(createList(lib(), 'favorites', 'l2')).toEqual({ ok: false, error: 'duplicate-name' });
  });

  it('renames and deletes, and refuses an unknown list', () => {
    expect(ok(renameList(lib(), 'l1', 'Best')).lists[0]!.name).toBe('Best');
    expect(ok(deleteList(lib(), 'l1')).lists).toEqual([]);
    expect(renameList(lib(), 'zz', 'x')).toEqual({ ok: false, error: 'list-not-found' });
    expect(deleteList(lib(), 'zz')).toEqual({ ok: false, error: 'list-not-found' });
  });

  it('adds songs once each, in order, ignoring ones not in the library', () => {
    const after = ok(addToList(lib(), 'l1', ['b', 'a', 'ghost', 'b']));
    expect(after.lists[0]!.songIds).toEqual(['a', 'c', 'b']);
  });

  it('removes songs from a list without deleting them from the library', () => {
    const after = ok(removeFromList(lib(), 'l1', ['a']));
    expect(after.lists[0]!.songIds).toEqual(['c']);
    expect(after.songs).toHaveLength(3);
  });

  it('moves a song up or down, and stops at the ends', () => {
    const three = ok(addToList(lib(), 'l1', ['b'])); // a, c, b
    expect(ok(moveInList(three, 'l1', 'b', -1)).lists[0]!.songIds).toEqual(['a', 'b', 'c']);
    expect(ok(moveInList(three, 'l1', 'a', 1)).lists[0]!.songIds).toEqual(['c', 'a', 'b']);
    expect(ok(moveInList(three, 'l1', 'a', -1)).lists[0]!.songIds).toEqual(['a', 'c', 'b']);
    expect(moveInList(three, 'l1', 'ghost', 1)).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('sameLibrary', () => {
  it('tells whether anything changed', () => {
    expect(sameLibrary(lib(), lib())).toBe(true);
    expect(sameLibrary(lib(), ok(updateSong(lib(), 'a', { title: 'New' })))).toBe(false);
    expect(sameLibrary(lib(), ok(createList(lib(), 'More', 'l9')))).toBe(false);
  });
});

describe('singer photos', () => {
  const make = (id: string, artist: string, extra: Partial<Song> = {}): Song => ({
    id, title: id, artist, artistKey: normalizeArtist(artist), language: 'English', genres: [], durationSec: 1, channel: 'c',
    addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0, ...extra,
  });
  const lib = (...songs: Song[]) => ({ songs, lists: [] });
  const PHOTO = 'https://img/q.jpg';
  const images = (result: { ok: boolean; library?: { songs: Song[] } }) => result.library!.songs.map((s) => s.artistImage);

  it('puts a photo on all of a singer’s songs, and no one else’s', () => {
    const result = setSingerPhoto(lib(make('a', 'Queen'), make('b', 'queen'), make('c', 'Abba')), 'queen', ` ${PHOTO} `);
    expect(images(result as never)).toEqual([PHOTO, PHOTO, undefined]);
  });
  it('refuses an address that is not https, or a singer who has no songs', () => {
    expect(setSingerPhoto(lib(make('a', 'Queen')), 'queen', 'http://img/q.jpg')).toEqual({ ok: false, error: 'bad-address' });
    expect(setSingerPhoto(lib(make('a', 'Queen')), 'abba', PHOTO)).toEqual({ ok: false, error: 'not-found' });
  });
  it('gives a new song its singer’s photo', () => {
    const result = addSong(lib(make('a', 'Queen', { artistImage: PHOTO })), make('b', 'Queen'));
    expect(images(result as never)).toEqual([PHOTO, PHOTO]);
  });
  it('does not take the photo along when a song moves to another singer', () => {
    const moved = updateSong(lib(make('a', 'Queen', { artistImage: PHOTO })), 'a', { artist: 'Abba' });
    expect(images(moved as never)).toEqual([undefined]);
  });
  it('shares the photo when two singers are merged', () => {
    const merged = mergeSingers(lib(make('a', 'Beatles'), make('b', 'The Fab Four', { artistImage: PHOTO })), ['beatles', 'fab four'], 'Beatles');
    expect(images(merged as never)).toEqual([PHOTO, PHOTO]);
  });
});

describe('singer records', () => {
  const two = () => ({
    songs: [song('a', 'Alpha', 'Queen', { country: 'United Kingdom' }), song('b', 'Bravo', 'Queen'), song('c', 'Charlie', 'ABBA', { country: 'Sweden' })],
    lists: [],
  });

  it('changes the country of all the singer\'s songs when one song\'s country is changed', () => {
    const after = ok(updateSong(two(), 'b', { country: 'Japan' }));
    expect(after.songs.map((s) => s.country)).toEqual(['Japan', 'Japan', 'Sweden']);
  });

  it('takes the new singer\'s country when the song moves, even though the form still holds the old one', () => {
    const after = ok(updateSong(two(), 'b', { artist: 'ABBA', country: 'United Kingdom' }));
    expect(after.songs[1]).toMatchObject({ artist: 'ABBA', country: 'Sweden' });
    expect(after.songs[0]!.country).toBe('United Kingdom');
  });

  it('respells a singer who has only that song, and leaves a shared one alone', () => {
    expect(ok(updateSong(two(), 'c', { artist: 'Abba' })).artists!.map((a) => a.name)).toEqual(['Queen', 'Abba']);
    expect(ok(updateSong(two(), 'b', { artist: 'QUEEN' })).songs[1]!.artist).toBe('Queen');
  });

  it('keeps a renamed singer\'s id, and files their old name as an alias', () => {
    const after = ok(mergeSingers(two(), ['queen'], 'Queen + Adam Lambert'));
    expect(after.artists![0]).toEqual({ id: 'queen', name: 'Queen + Adam Lambert', aliases: ['Queen'], country: 'United Kingdom' });
    const added = ok(addSong(after, song('d', 'Delta', 'Queen')));
    expect(added.songs[3]).toMatchObject({ artist: 'Queen + Adam Lambert', artistIds: ['queen'] });
  });

  it('keeps both singers of a duet through an edit that does not touch them', () => {
    const start = ok(updateSong(two(), 'a', { artists: ['Queen', 'ABBA'] }));
    const after = ok(updateSong(start, 'a', { title: 'Duet', artist: 'Queen & ABBA' }));
    expect(after.songs[0]).toMatchObject({ artist: 'Queen & ABBA', artistIds: ['queen', 'abba'] });
  });

  it('drops a singer with their last song', () => {
    expect(ok(removeSongs(two(), ['c'])).artists!.map((a) => a.name)).toEqual(['Queen']);
  });
});

describe('updateArtist', () => {
  const start = () => ({
    songs: [song('a', 'Alpha', 'Queen'), song('b', 'Bravo', 'Queen feat. David Bowie'), song('c', 'Charlie', 'ABBA')],
    lists: [],
  });
  const edit = { name: 'Queen', aliases: [] as string[], country: '', image: '' };

  it('renames the singer on all their songs, keeping the id and the old name as an alias', () => {
    const after = ok(updateArtist(start(), 'queen', { ...edit, name: 'Queen II' }));
    expect(after.artists![0]).toEqual({ id: 'queen', name: 'Queen II', aliases: ['Queen'] });
    expect(after.songs.map((s) => s.artist)).toEqual(['Queen II', 'Queen II feat. David Bowie', 'ABBA']);
  });

  it('does not keep the old spelling when only capitals or accents change', () => {
    expect(ok(updateArtist(start(), 'queen', { ...edit, name: 'QUEEN' })).artists![0]).toEqual({ id: 'queen', name: 'QUEEN' });
  });

  it('sets and clears the other names, country and photo', () => {
    const full = ok(updateArtist(start(), 'queen', { name: 'Queen', aliases: [' 皇后 ', '皇后', ''], country: 'United Kingdom', image: 'https://img/q.jpg' }));
    expect(full.artists![0]).toEqual({ id: 'queen', name: 'Queen', aliases: ['皇后'], country: 'United Kingdom', image: 'https://img/q.jpg' });
    expect(full.songs[0]).toMatchObject({ country: 'United Kingdom', artistImage: 'https://img/q.jpg' });
    const cleared = ok(updateArtist(full, 'queen', edit));
    expect(cleared.artists![0]).toEqual({ id: 'queen', name: 'Queen' });
    expect(cleared.songs[0]).not.toHaveProperty('country');
  });

  it('refuses a name another singer has, an empty name, a bad photo address and an unknown singer', () => {
    expect(updateArtist(start(), 'queen', { ...edit, name: 'abba' })).toEqual({ ok: false, error: 'singer-exists' });
    expect(updateArtist(start(), 'queen', { ...edit, aliases: ['Abba'] })).toEqual({ ok: false, error: 'singer-exists' });
    expect(updateArtist(start(), 'queen', { ...edit, name: ' ' })).toEqual({ ok: false, error: 'empty-artist' });
    expect(updateArtist(start(), 'queen', { ...edit, image: 'http://x' })).toEqual({ ok: false, error: 'bad-address' });
    expect(updateArtist(start(), 'nobody', edit)).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('addSong with other names for the singer', () => {
  it('saves them on the singer, not on the song', () => {
    const after = ok(addSong({ songs: [], lists: [] }, song('a', '十年', '陳奕迅', { aliases: ['Eason Chan', 'Ten Years'] }), ['Eason Chan']));
    expect(after.artists![0]!.aliases).toEqual(['Eason Chan']);
    expect(after.songs[0]!.aliases).toEqual(['Ten Years']);
  });

  it('leaves out a name that belongs to another singer', () => {
    const before = ok(addSong({ songs: [], lists: [] }, song('a', 'Alpha', 'ABBA')));
    const after = ok(addSong(before, song('b', 'Bravo', 'Queen'), ['Abba', 'queen']));
    expect(after.artists![1]).toEqual({ id: 'queen', name: 'Queen' });
  });
});
