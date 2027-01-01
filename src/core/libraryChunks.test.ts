// @vitest-environment node
import { linkArtists, storedSong } from './artists';
import { MAX_CHUNKS, packLibrary, SONGS_PER_CHUNK, stableJson, unpackLibrary } from './libraryChunks';
import type { Song, SongList } from './model';

function songs(n: number): Song[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `id${String(i).padStart(9, '0')}`,
    title: `Song ${i}`,
    artist: 'Someone',
    artistKey: 'someone',
    language: 'English',
    genres: ['Pop'],
    durationSec: 200,
    channel: 'Karaoke Co',
    addedAt: 0,
    addedBy: 'host',
    status: 'live',
    refreshedAt: 0,
  }));
}
const LISTS: SongList[] = [{ id: 'l1', name: 'Favorites', songIds: ['id000000000'] }];

describe('packLibrary', () => {
  it.each([
    [0, 0],
    [1, 1],
    [SONGS_PER_CHUNK, 1],
    [SONGS_PER_CHUNK + 1, 2],
    [1_200, 3],
  ])('puts %i songs into %i chunk(s)', (count, chunks) => {
    const packed = packLibrary(songs(count), LISTS, 7);
    expect(packed.chunks).toHaveLength(chunks);
    const singers = count ? 1 : 0;
    expect(packed.index).toEqual({ version: 7, chunkCount: chunks, songCount: count, artistChunkCount: singers, artistCount: singers, lists: LISTS });
    expect(packed.artistChunks).toHaveLength(singers);
    expect(packed.chunks.every((c) => c.songs.length <= SONGS_PER_CHUNK)).toBe(true);
  });

  it('keeps every chunk well under Firestore\'s 1 MiB document limit', () => {
    const packed = packLibrary(songs(SONGS_PER_CHUNK), [], 1);
    // Real songs are about 700 bytes with a singer photo; test songs are smaller, so allow 4x headroom.
    expect(JSON.stringify(packed.chunks[0]).length).toBeLessThan(1_048_576 / 4);
  });

  it('keeps the songs in order and does not change the list it is given', () => {
    const input = songs(1_200);
    const copy = [...input];
    const packed = packLibrary(input, LISTS, 1);
    expect(packed.chunks.flatMap((c) => c.songs).map((s) => s.id)).toEqual(copy.map((s) => s.id));
    expect(input).toEqual(copy);
  });
});

describe('unpackLibrary', () => {
  it('gives back what was packed', () => {
    const input = songs(1_200);
    const { index, chunks, artistChunks } = packLibrary(input, LISTS, 4);
    expect(unpackLibrary(index, chunks, artistChunks)).toEqual({ ok: true, library: { version: 4, ...linkArtists(input), lists: LISTS } });
  });

  it('gives back an empty library', () => {
    const { index, chunks } = packLibrary([], [], 1);
    expect(unpackLibrary(index, chunks)).toEqual({ ok: true, library: { version: 1, songs: [], artists: [], lists: [] } });
  });

  it('refuses when a chunk is missing, rather than showing half a library', () => {
    const { index, chunks } = packLibrary(songs(1_200), LISTS, 1);
    expect(unpackLibrary(index, chunks.slice(0, 2))).toEqual({ ok: false, error: 'missing-chunk' });
    expect(unpackLibrary(index, [chunks[0]!, undefined, chunks[2]!])).toEqual({ ok: false, error: 'missing-chunk' });
  });

  it('refuses when the number of songs does not match the index', () => {
    const { index, chunks, artistChunks } = packLibrary(songs(10), [], 1);
    expect(unpackLibrary({ ...index, songCount: 11 }, chunks, artistChunks)).toEqual({ ok: false, error: 'count-mismatch' });
  });

  it('refuses a missing singer chunk or the wrong number of singers', () => {
    const { index, chunks, artistChunks } = packLibrary(songs(10), [], 1);
    expect(unpackLibrary(index, chunks)).toEqual({ ok: false, error: 'missing-chunk' });
    expect(unpackLibrary({ ...index, artistCount: 2 }, chunks, artistChunks)).toEqual({ ok: false, error: 'count-mismatch' });
  });

  it('reads a library published before singers had their own documents', () => {
    const input = songs(3);
    const index = { version: 2, chunkCount: 1, songCount: 3, lists: [] };
    const result = unpackLibrary(index, [{ songs: input as never }]);
    expect(result).toEqual({ ok: true, library: { version: 2, ...linkArtists(input), lists: [] } });
    if (result.ok) expect(storedSong(result.library.songs[0]!).artistIds).toEqual(['someone']);
  });

  it('refuses an index that is not shaped right', () => {
    expect(unpackLibrary({ version: 'x' } as never, [])).toEqual({ ok: false, error: 'bad-index' });
    expect(unpackLibrary(null as never, [])).toEqual({ ok: false, error: 'bad-index' });
  });

  it('refuses an index that asks for an absurd number of chunks, so a bad document cannot cause thousands of reads', () => {
    const { index } = packLibrary([], [], 1);
    expect(unpackLibrary({ ...index, chunkCount: MAX_CHUNKS + 1 }, [])).toEqual({ ok: false, error: 'bad-index' });
    expect(unpackLibrary({ ...index, chunkCount: -1 }, [])).toEqual({ ok: false, error: 'bad-index' });
  });
});

describe('stableJson', () => {
  it('is the same whatever order the keys were written in, at any depth', () => {
    expect(stableJson({ b: 1, a: { d: [{ y: 1, x: 2 }], c: 3 } })).toBe(stableJson({ a: { c: 3, d: [{ x: 2, y: 1 }] }, b: 1 }));
  });
  it('still tells different data apart, and keeps array order', () => {
    expect(stableJson({ a: [1, 2] })).not.toBe(stableJson({ a: [2, 1] }));
    expect(stableJson({ a: 1 })).not.toBe(stableJson({ a: 2 }));
  });
});
