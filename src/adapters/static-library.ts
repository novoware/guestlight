import { linkArtists } from '../core/artists';
import { isStale } from '../core/library';
import type { Song } from '../core/model';
import type { LibrarySnapshot, LibraryStore } from '../ports/LibraryStore';

// A library bundled with the app. Used for the starter songs until the real library lives in
// Firestore (Phase 5). Stored YouTube data may not be kept past 30 days, so songs that old are
// left out until the starter library is rebuilt (npm run build:starter-library).
export function createStaticLibrary(snapshot: LibrarySnapshot, now: () => number = Date.now): LibraryStore {
  return {
    async load() {
      return withoutStaleSongs({ ...snapshot, ...linkArtists(snapshot.songs, snapshot.artists) }, now(), 'Starter library', 'Rebuild it with npm run build:starter-library.');
    },
  };
}

// Leaves out songs whose YouTube data is more than 30 days old. Used for every library source.
export function withoutStaleSongs<T extends { songs: Song[] }>(library: T, nowMs: number, name = 'Library', hint = ''): T {
  const songs = library.songs.filter((song) => !isStale(song, nowMs));
  if (songs.length < library.songs.length) {
    console.warn(`${name}: ${library.songs.length - songs.length} song(s) are older than 30 days and were left out. ${hint}`.trim());
  }
  return { ...library, songs };
}
