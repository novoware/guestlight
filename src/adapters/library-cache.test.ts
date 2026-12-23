import 'fake-indexeddb/auto';
import type { Song } from '../core/model';
import { createIndexedDbLibraryCache, createMemoryLibraryCache } from './library-cache';

const song = (id: string): Song => ({
  id, title: id, artist: 'A', artistKey: 'a', language: 'English', genres: ['Pop'], durationSec: 200,
  channel: 'C', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0,
});
const lib = (version: number, ...ids: string[]) => ({ version, songs: ids.map(song), lists: [{ id: 'l', name: 'L', songIds: ids }] });

let n = 0;
const freshName = () => `test-db-${++n}`;

describe.each([
  ['in memory', () => createMemoryLibraryCache()],
  ['in IndexedDB', () => createIndexedDbLibraryCache(freshName())],
])('the library cache, %s', (_label, make) => {
  it('has nothing until something is stored', async () => {
    expect(await make().get('host')).toBeUndefined();
  });

  it('gives back what was stored, songs and lists included', async () => {
    const cache = make();
    await cache.put('host', lib(3, 'a', 'b'));
    expect(await cache.get('host')).toEqual(lib(3, 'a', 'b'));
  });

  it('replaces an older version, and keeps hosts apart', async () => {
    const cache = make();
    await cache.put('host1', lib(1, 'a'));
    await cache.put('host2', lib(5, 'x'));
    await cache.put('host1', lib(2, 'a', 'b'));
    expect((await cache.get('host1'))!.version).toBe(2);
    expect((await cache.get('host2'))!.songs.map((s) => s.id)).toEqual(['x']);
  });
});

describe('the IndexedDB cache', () => {
  it('is still there for the next visit', async () => {
    const name = freshName();
    await createIndexedDbLibraryCache(name).put('host', lib(9, 'a'));
    expect((await createIndexedDbLibraryCache(name).get('host'))!.version).toBe(9); // a new instance, as after a reload
  });

  it('never throws when the browser will not store anything (private mode, blocked storage)', async () => {
    const real = indexedDB.open.bind(indexedDB);
    indexedDB.open = (() => {
      throw new Error('blocked');
    }) as never;
    try {
      const cache = createIndexedDbLibraryCache(freshName());
      await expect(cache.get('host')).resolves.toBeUndefined();
      await expect(cache.put('host', lib(1, 'a'))).resolves.toBeUndefined();
    } finally {
      indexedDB.open = real;
    }
  });
});
