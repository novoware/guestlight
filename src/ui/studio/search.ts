import { searchSongs } from '../../core/library';
import type { Song } from '../../core/model';

// Studio's search: the same word matching guests get, but it also finds broken songs, which the
// host needs to see in order to fix them.
export function searchAllSongs(songs: readonly Song[], query: string): Song[] {
  if (!query.trim()) return [...songs];
  const asLive = songs.map((s) => ({ ...s, status: 'live' as const }));
  const hit = new Set(searchSongs(asLive, query).map((s) => s.id));
  return songs.filter((s) => hit.has(s.id));
}
