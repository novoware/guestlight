import type { LibraryData } from '../core/libraryEdit';

// Studio's side of the library: read exactly what is stored (stale songs included, so they can
// be refreshed) and publish an edited copy. Only the host's own library can be written.
export interface StoredLibrary extends LibraryData {
  version: number; // 0 when the host has not published anything yet
  outdated?: boolean; // stored in an older format; publishing rewrites it
}

// Someone else (another tab, another device) published since this copy was read. Nothing was
// written. Read again, then redo the edit.
export class LibraryChangedError extends Error {
  constructor() {
    super('The library was changed somewhere else since you opened it.');
    this.name = 'LibraryChangedError';
  }
}

export interface LibraryWriter {
  read(hostUid: string): Promise<StoredLibrary>;
  // Writes the library as version baseVersion + 1, rewriting only the chunks that changed.
  // Throws LibraryChangedError if the stored version is no longer baseVersion.
  publish(hostUid: string, library: LibraryData, baseVersion: number): Promise<{ version: number }>;
}
