// How the library is packed into Firestore documents. One document per song would cost a read
// per song for every guest, so songs are packed into a few chunk documents plus a small index.
// Pure: no Firebase here; the adapter reads and writes the pieces.

import type { Song, SongList } from './model';

// Firestore documents are limited to 1 MiB. A song with a singer photo URL is about 700 bytes,
// so 500 songs is about 350 KB: plenty of room, and a chunk is still one cheap read.
export const SONGS_PER_CHUNK = 500;
// A sanity limit on a library's size (50,000 songs), so a corrupt index cannot cause a flood of reads.
export const MAX_CHUNKS = 100;

// JSON with object keys in sorted order, so two copies of the same data compare equal even when
// one has been through Firestore, which does not keep the order keys were written in.
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

export interface LibraryIndex {
  version: number; // bumped on every edit; phones reload only when it differs from their cache
  chunkCount: number;
  songCount: number;
  lists: SongList[];
}

export interface LibraryChunk {
  songs: Song[];
}

export interface PackedLibrary {
  index: LibraryIndex;
  chunks: LibraryChunk[];
}

export function packLibrary(songs: readonly Song[], lists: readonly SongList[], version: number): PackedLibrary {
  const chunks: LibraryChunk[] = [];
  for (let i = 0; i < songs.length; i += SONGS_PER_CHUNK) {
    chunks.push({ songs: songs.slice(i, i + SONGS_PER_CHUNK) });
  }
  return { index: { version, chunkCount: chunks.length, songCount: songs.length, lists: [...lists] }, chunks };
}

export type UnpackResult =
  | { ok: true; library: { version: number; songs: Song[]; lists: SongList[] } }
  | { ok: false; error: 'bad-index' | 'missing-chunk' | 'count-mismatch' };

// Puts a library back together. It refuses a library with a missing chunk or the wrong number
// of songs, so a phone never shows half a library.
export function unpackLibrary(index: LibraryIndex, chunks: readonly (LibraryChunk | undefined)[]): UnpackResult {
  if (
    !index ||
    typeof index.version !== 'number' ||
    !Number.isInteger(index.chunkCount) ||
    index.chunkCount < 0 ||
    index.chunkCount > MAX_CHUNKS ||
    !Number.isInteger(index.songCount) ||
    !Array.isArray(index.lists)
  ) {
    return { ok: false, error: 'bad-index' };
  }
  const present = chunks.slice(0, index.chunkCount);
  if (present.length < index.chunkCount || present.some((c) => !c || !Array.isArray(c.songs))) {
    return { ok: false, error: 'missing-chunk' };
  }
  const songs = present.flatMap((c) => c!.songs);
  if (songs.length !== index.songCount) return { ok: false, error: 'count-mismatch' };
  return { ok: true, library: { version: index.version, songs, lists: index.lists } };
}
