import type { Artist, Song, SongList } from '../core/model';

// The library as a phone or Stage last saw it, so the next visit costs no chunk reads. Plain
// IndexedDB, no library: one small record per host, written whole.
export interface CachedLibrary {
  version: number;
  songs: Song[];
  artists?: Artist[];
  lists: SongList[];
}

export interface LibraryCache {
  get(hostUid: string): Promise<CachedLibrary | undefined>;
  put(hostUid: string, library: CachedLibrary): Promise<void>;
}

const STORE = 'library';

// A cache that cannot fail the app: if IndexedDB is missing or blocked (some private modes),
// reads find nothing and writes do nothing, and the library is simply fetched every time.
export function createIndexedDbLibraryCache(dbName = 'guestlight'): LibraryCache {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  const run = async <T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = act(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  };

  return {
    async get(hostUid) {
      try {
        return (await run<CachedLibrary | undefined>('readonly', (s) => s.get(hostUid))) ?? undefined;
      } catch {
        return undefined;
      }
    },
    async put(hostUid, library) {
      try {
        await run('readwrite', (s) => s.put(library, hostUid));
      } catch {
        // Nothing to do: the cache is an optimization.
      }
    },
  };
}

// For tests, and as the cache when there is nowhere to store anything.
export function createMemoryLibraryCache(): LibraryCache {
  const store = new Map<string, CachedLibrary>();
  return {
    async get(hostUid) {
      return store.get(hostUid);
    },
    async put(hostUid, library) {
      store.set(hostUid, library);
    },
  };
}
