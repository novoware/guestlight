import { doc, getDoc, type Firestore } from 'firebase/firestore';
import { unpackLibrary, type LibraryChunk, type LibraryIndex } from '../core/libraryChunks';
import type { LibraryStore } from '../ports/LibraryStore';
import type { LibraryCache } from './library-cache';
import { withoutStaleSongs } from './static-library';

export interface FirestoreLibraryDeps {
  db: Firestore;
  cache: LibraryCache;
  // Used while the host has no library in Firestore yet (the bundled starter songs).
  fallback: LibraryStore;
  now?: () => number;
}

const isDenied = (error: unknown) => (error as { code?: string } | null)?.code === 'permission-denied';

// Reads the host's library from Firestore: one read for the index, and the chunk documents only
// when the version differs from the copy cached on this device. Costs 1 read on a normal visit.
//
//   no library document, or rules that do not allow reading it yet  -> the fallback library
//   cannot reach Firestore, or the library is incomplete            -> the cached copy, if any
//
// Songs whose YouTube data is more than 30 days old are always left out.
export function createFirestoreLibrary({ db, cache, fallback, now = Date.now }: FirestoreLibraryDeps): LibraryStore {
  return {
    async load(hostUid) {
      const cached = await cache.get(hostUid);
      const fromCache = () => withoutStaleSongs(cached!, now());

      let index: LibraryIndex;
      try {
        const snap = await getDoc(doc(db, 'libraries', hostUid));
        if (!snap.exists()) return fallback.load(hostUid);
        index = snap.data() as LibraryIndex;
      } catch (error) {
        if (isDenied(error)) return fallback.load(hostUid);
        if (cached) return fromCache();
        throw error;
      }

      if (cached && cached.version === index.version) return fromCache();

      try {
        const count = Number.isInteger(index.chunkCount) ? index.chunkCount : 0;
        const chunkDocs = await Promise.all(
          Array.from({ length: Math.min(Math.max(count, 0), 101) }, (_, n) => getDoc(doc(db, 'libraries', hostUid, 'chunks', String(n)))),
        );
        const result = unpackLibrary(
          index,
          chunkDocs.map((c) => (c.exists() ? (c.data() as LibraryChunk) : undefined)),
        );
        if (!result.ok) throw new Error(`The library is incomplete (${result.error})`);
        await cache.put(hostUid, result.library);
        return withoutStaleSongs(result.library, now());
      } catch (error) {
        if (cached) return fromCache();
        throw error;
      }
    },
  };
}
