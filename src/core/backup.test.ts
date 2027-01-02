import { describe, expect, it } from 'vitest';
import { backupText, oldBackups } from './backup';
import { normalizeArtist } from './library';
import { libraryToJson, parseLibraryJson } from './libraryTransfer';
import type { Song } from './model';
import { dueForRefresh } from './refresh';

const NOW = Date.UTC(2027, 0, 2, 13, 4, 5);
const song = (id: string, extra: Partial<Song> = {}): Song => ({
  id, title: 'Alpha', artist: 'Queen', artistKey: normalizeArtist('Queen'), language: 'English', genres: ['Rock'],
  durationSec: 200, channel: 'Karaoke Co', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: NOW, ...extra,
});
const A = 'aaaaaaaaaaa';
const library = () => ({ songs: [song(A)], lists: [{ id: 'l', name: 'L', songIds: [A] }] });

describe('oldBackups', () => {
  it('is everything but the newest ten, whatever order they come in', () => {
    const files = Array.from({ length: 12 }, (_, i) => ({ id: `f${i}`, name: 'n', createdAt: i }));
    expect(oldBackups([...files].reverse()).map((f) => f.id)).toEqual(['f1', 'f0']);
    expect(oldBackups(files).map((f) => f.id)).toEqual(['f1', 'f0']);
    expect(oldBackups(files.slice(0, 10))).toEqual([]);
  });
});

describe('backupText', () => {
  it('leaves out YouTube’s channel name and length, and marks the song to be refreshed', () => {
    const text = backupText(library());
    expect(text).not.toContain('Karaoke Co');
    const parsed = parseLibraryJson(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.problems).toEqual([]);
    expect(parsed.library.songs[0]).toMatchObject({ id: A, title: 'Alpha', genres: ['Rock'], channel: '', durationSec: 0, refreshedAt: 0 });
    expect(parsed.library.lists[0]!.songIds).toEqual([A]);
    expect(dueForRefresh(parsed.library.songs, NOW)).toHaveLength(1);
  });

  it('can still be read after a refresh found the video gone', () => {
    const gone = { songs: [song(A, { durationSec: 0, channel: '', status: 'broken' })], lists: [] };
    const parsed = parseLibraryJson(libraryToJson(gone));
    expect(parsed.ok && parsed.problems).toEqual([]);
  });

  it('does not let a live, refreshed song go without a length', () => {
    const parsed = parseLibraryJson(libraryToJson({ songs: [song(A, { durationSec: 0 })], lists: [] }));
    expect(parsed.ok && parsed.problems).toEqual([{ where: 'song 1', message: 'no usable duration' }]);
  });
});
