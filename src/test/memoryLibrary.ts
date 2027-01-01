import type { LibraryData } from '../core/libraryEdit';
import { LibraryChangedError, type LibraryWriter, type StoredLibrary } from '../ports/LibraryWriter';

// A LibraryWriter for tests: keeps the library in memory and follows the same version rules as
// the Firestore adapter.
export interface MemoryLibraryWriter extends LibraryWriter {
  stored(): StoredLibrary;
  publishes: { library: LibraryData; baseVersion: number }[];
  publishedElsewhere(library: LibraryData): void; // another tab publishes
  failWith(error: Error | null): void; // the next publishes fail with this
}

export function createMemoryLibraryWriter(initial: LibraryData = { songs: [], lists: [] }, version = initial.songs.length ? 1 : 0): MemoryLibraryWriter {
  let current: StoredLibrary = { version, songs: initial.songs, artists: initial.artists, lists: initial.lists };
  if ((initial as StoredLibrary).outdated) current.outdated = true;
  let failure: Error | null = null;
  const publishes: MemoryLibraryWriter['publishes'] = [];
  return {
    publishes,
    stored: () => current,
    publishedElsewhere(library) {
      current = { version: current.version + 1, ...library };
    },
    failWith(error) {
      failure = error;
    },
    async read() {
      return current;
    },
    async publish(_hostUid, library, baseVersion) {
      if (failure) throw failure;
      if (current.version !== baseVersion) throw new LibraryChangedError();
      publishes.push({ library, baseVersion });
      current = { version: baseVersion + 1, songs: library.songs, artists: library.artists, lists: library.lists };
      return { version: current.version };
    },
  };
}
