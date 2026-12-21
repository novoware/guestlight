import type { LibrarySnapshot, LibraryStore } from '../ports/LibraryStore';

// A library bundled with the app. Used for the starter songs until the real library lives
// in Firestore (Phase 5).
export function createStaticLibrary(snapshot: LibrarySnapshot): LibraryStore {
  return { load: async () => snapshot };
}
