import { doc, getDoc, runTransaction, type Firestore } from 'firebase/firestore';
import { packLibrary, stableJson, unpackLibrary, type LibraryChunk, type LibraryIndex } from '../core/libraryChunks';
import { LibraryChangedError, type LibraryWriter } from '../ports/LibraryWriter';

// Firestore rejects undefined values; the JSON round trip drops them.
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function createFirestoreLibraryWriter(db: Firestore): LibraryWriter {
  const indexRef = (hostUid: string) => doc(db, 'libraries', hostUid);
  const chunkRef = (hostUid: string, n: number) => doc(db, 'libraries', hostUid, 'chunks', String(n));

  return {
    async read(hostUid) {
      const snap = await getDoc(indexRef(hostUid));
      if (!snap.exists()) return { version: 0, songs: [], lists: [] };
      const index = snap.data() as LibraryIndex;
      const count = Number.isInteger(index.chunkCount) ? index.chunkCount : 0;
      const chunkDocs = await Promise.all(Array.from({ length: Math.min(Math.max(count, 0), 101) }, (_, n) => getDoc(chunkRef(hostUid, n))));
      const result = unpackLibrary(index, chunkDocs.map((c) => (c.exists() ? (c.data() as LibraryChunk) : undefined)));
      if (!result.ok) throw new Error(`The stored library is incomplete (${result.error})`);
      return result.library;
    },

    async publish(hostUid, library, baseVersion) {
      return runTransaction(db, async (tx) => {
        const current = await tx.get(indexRef(hostUid));
        const stored = current.exists() ? (current.data() as LibraryIndex) : null;
        if ((stored?.version ?? 0) !== baseVersion) throw new LibraryChangedError();

        // Read the chunks that exist now, so only the ones that changed are written again.
        const oldCount = Math.min(stored?.chunkCount ?? 0, 100);
        const old = await Promise.all(Array.from({ length: oldCount }, (_, n) => tx.get(chunkRef(hostUid, n))));

        const version = baseVersion + 1;
        const { index, chunks } = packLibrary(library.songs, library.lists, version);
        chunks.forEach((chunk, n) => {
          const before = old[n];
          if (!before?.exists() || stableJson(before.data()) !== stableJson(chunk)) tx.set(chunkRef(hostUid, n), plain(chunk));
        });
        for (let n = chunks.length; n < oldCount; n++) tx.delete(chunkRef(hostUid, n));
        tx.set(indexRef(hostUid), plain(index));
        return { version };
      });
    },
  };
}
