import { doc, getDoc, runTransaction, type Firestore } from 'firebase/firestore';
import { packLibrary, stableJson, type LibraryIndex } from '../core/libraryChunks';
import { readLibraryDocs } from './firestore-library-docs';
import { LibraryChangedError, type LibraryWriter } from '../ports/LibraryWriter';

// Firestore rejects undefined values; the JSON round trip drops them.
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function createFirestoreLibraryWriter(db: Firestore): LibraryWriter {
  const indexRef = (hostUid: string) => doc(db, 'libraries', hostUid);
  const chunkRef = (hostUid: string, id: string) => doc(db, 'libraries', hostUid, 'chunks', id);

  return {
    async read(hostUid) {
      const snap = await getDoc(indexRef(hostUid));
      if (!snap.exists()) return { version: 0, songs: [], lists: [] };
      const index = snap.data() as LibraryIndex;
      const result = await readLibraryDocs(db, hostUid, index);
      if (!result.ok) throw new Error(`The stored library is incomplete (${result.error})`);
      // Without singer documents, it was published before singers were stored on their own.
      return { ...result.library, ...(index.artistChunkCount === undefined ? { outdated: true } : {}) };
    },

    async publish(hostUid, library, baseVersion) {
      return runTransaction(db, async (tx) => {
        const current = await tx.get(indexRef(hostUid));
        const stored = current.exists() ? (current.data() as LibraryIndex) : null;
        if ((stored?.version ?? 0) !== baseVersion) throw new LibraryChangedError();

        // Read the chunks that exist now, so only the ones that changed are written again.
        const artistRef = (n: number) => chunkRef(hostUid, `artists-${n}`);
        const songRef = (n: number) => chunkRef(hostUid, String(n));
        const readOld = (ref: typeof songRef, count = 0) =>
          Promise.all(Array.from({ length: Math.min(count, 100) }, (_, n) => tx.get(ref(n))));
        const old = await readOld(songRef, stored?.chunkCount);
        const oldArtists = await readOld(artistRef, stored?.artistChunkCount);

        const version = baseVersion + 1;
        const { index, chunks, artistChunks } = packLibrary(library.songs, library.lists, version, library.artists);
        const write = (ref: typeof songRef, next: object[], before: typeof old) => {
          next.forEach((chunk, n) => {
            const was = before[n];
            if (!was?.exists() || stableJson(was.data()) !== stableJson(plain(chunk))) tx.set(ref(n), plain(chunk));
          });
          for (let n = next.length; n < before.length; n++) tx.delete(ref(n));
        };
        write(songRef, chunks, old);
        write(artistRef, artistChunks, oldArtists);
        tx.set(indexRef(hostUid), plain(index));
        return { version };
      });
    },
  };
}
