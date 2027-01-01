import { doc, getDoc, type Firestore } from 'firebase/firestore';
import { unpackLibrary, type ArtistChunk, type LibraryChunk, type LibraryIndex, type UnpackResult } from '../core/libraryChunks';

// Reads the song and singer documents an index points to, and puts the library together. Both
// kinds live under chunks/, so the same security rule covers them.
export async function readLibraryDocs(db: Firestore, hostUid: string, index: LibraryIndex): Promise<UnpackResult> {
  const read = <T>(count: unknown, id: (n: number) => string) => {
    const length = Number.isInteger(count) ? Math.min(Math.max(count as number, 0), 101) : 0;
    return Promise.all(
      Array.from({ length }, async (_, n) => {
        const snap = await getDoc(doc(db, 'libraries', hostUid, 'chunks', id(n)));
        return snap.exists() ? (snap.data() as T) : undefined;
      }),
    );
  };
  const [chunks, artistChunks] = await Promise.all([
    read<LibraryChunk>(index.chunkCount, String),
    read<ArtistChunk>(index.artistChunkCount, (n) => `artists-${n}`),
  ]);
  return unpackLibrary(index, chunks, artistChunks);
}
