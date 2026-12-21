import { isStale } from '../core/library';
import type { LibrarySnapshot, LibraryStore } from '../ports/LibraryStore';

// A library bundled with the app. Used for the starter songs until the real library lives in
// Firestore (Phase 5). Stored YouTube data may not be kept past 30 days, so songs that old are
// left out until the starter library is rebuilt (npm run build:starter-library).
export function createStaticLibrary(snapshot: LibrarySnapshot, now: () => number = Date.now): LibraryStore {
  return {
    async load() {
      const songs = snapshot.songs.filter((song) => !isStale(song, now()));
      if (songs.length < snapshot.songs.length) {
        console.warn(
          `Starter library: ${snapshot.songs.length - songs.length} song(s) are older than 30 days and were left out. Rebuild it with npm run build:starter-library.`,
        );
      }
      return { ...snapshot, songs };
    },
  };
}
