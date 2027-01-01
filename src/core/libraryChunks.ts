// How the library is packed into Firestore documents. One document per song would cost a read
// per song for every guest, so songs are packed into a few chunk documents plus a small index.
// Pure: no Firebase here; the adapter reads and writes the pieces.

import { linkArtists, storedSong } from './artists';
import type { Artist, Song, SongList, StoredSong } from './model';

// Firestore documents are limited to 1 MiB. A song is under 700 bytes, so 500 songs is under
// 350 KB: plenty of room, and a chunk is still one cheap read. A singer is about 250 bytes.
export const SONGS_PER_CHUNK = 500;
export const ARTISTS_PER_CHUNK = 1000;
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
  // Absent in libraries published before singers had their own documents.
  artistChunkCount?: number;
  artistCount?: number;
  lists: SongList[];
}

export interface LibraryChunk {
  songs: StoredSong[];
}

export interface ArtistChunk {
  artists: Artist[];
}

export interface PackedLibrary {
  index: LibraryIndex;
  chunks: LibraryChunk[];
  artistChunks: ArtistChunk[];
}

const slices = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

export function packLibrary(
  songs: readonly Song[],
  lists: readonly SongList[],
  version: number,
  records: readonly Artist[] = [],
): PackedLibrary {
  const linked = linkArtists(songs, records);
  const chunks = slices(linked.songs.map(storedSong), SONGS_PER_CHUNK).map((part) => ({ songs: part }));
  const artistChunks = slices(linked.artists, ARTISTS_PER_CHUNK).map((part) => ({ artists: part }));
  return {
    index: {
      version,
      chunkCount: chunks.length,
      songCount: songs.length,
      artistChunkCount: artistChunks.length,
      artistCount: linked.artists.length,
      lists: [...lists],
    },
    chunks,
    artistChunks,
  };
}

export type UnpackResult =
  | { ok: true; library: { version: number; songs: Song[]; artists: Artist[]; lists: SongList[] } }
  | { ok: false; error: 'bad-index' | 'missing-chunk' | 'count-mismatch' };

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_CHUNKS;

// Puts a library back together, new format or old. It refuses one with a missing chunk or the
// wrong number of songs or singers, so a phone never shows half a library.
export function unpackLibrary(
  index: LibraryIndex,
  chunks: readonly (LibraryChunk | undefined)[],
  artistChunks: readonly (ArtistChunk | undefined)[] = [],
): UnpackResult {
  if (
    !index ||
    typeof index.version !== 'number' ||
    !isCount(index.chunkCount) ||
    !isCount(index.artistChunkCount ?? 0) ||
    !Number.isInteger(index.songCount) ||
    !Array.isArray(index.lists)
  ) {
    return { ok: false, error: 'bad-index' };
  }
  const present = chunks.slice(0, index.chunkCount);
  const singers = artistChunks.slice(0, index.artistChunkCount ?? 0);
  if (
    present.length < index.chunkCount ||
    present.some((c) => !c || !Array.isArray(c.songs)) ||
    singers.length < (index.artistChunkCount ?? 0) ||
    singers.some((c) => !c || !Array.isArray(c.artists))
  ) {
    return { ok: false, error: 'missing-chunk' };
  }
  const songs = present.flatMap((c) => c!.songs);
  const artists = singers.flatMap((c) => c!.artists);
  if (songs.length !== index.songCount || artists.length !== (index.artistCount ?? 0)) return { ok: false, error: 'count-mismatch' };
  return { ok: true, library: { version: index.version, ...linkArtists(songs, artists), lists: index.lists } };
}
