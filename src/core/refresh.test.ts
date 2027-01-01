import { describe, expect, it } from 'vitest';
import { normalizeArtist } from './library';
import type { LibraryData } from './libraryEdit';
import type { Song } from './model';
import { dueForRefresh, refreshSongs } from './refresh';
import type { YouTubeVideo } from './youtubeVideo';

const DAY = 86_400_000;
const NOW = 100 * DAY;

const song = (id: string, extra: Partial<Song> = {}): Song => ({
  id, title: `Title ${id}`, artist: 'Queen', artistKey: normalizeArtist('Queen'), language: 'English', genres: ['Rock'],
  durationSec: 200, channel: 'Old Channel', addedAt: 1, addedBy: 'host', status: 'live', refreshedAt: NOW - 40 * DAY, ...extra,
});
const video = (id: string, extra: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
  id, title: 'Renamed on YouTube', channel: 'New Channel', durationSec: 210,
  embeddable: true, ageRestricted: false, isPublic: true, isLive: false, ...extra,
});
const library = (...songs: Song[]): LibraryData => ({ songs, lists: [{ id: 'l', name: 'L', songIds: songs.map((s) => s.id) }] });

describe('dueForRefresh', () => {
  it('is every song fetched more than 25 days ago, broken ones too', () => {
    const songs = [
      song('new', { refreshedAt: NOW - 25 * DAY }),
      song('old', { refreshedAt: NOW - 25 * DAY - 1 }),
      song('broken', { status: 'broken' }),
    ];
    expect(dueForRefresh(songs, NOW).map((s) => s.id)).toEqual(['old', 'broken']);
  });
});

describe('refreshSongs', () => {
  const run = (songs: Song[], videos: YouTubeVideo[], asked = songs.map((s) => s.id)) =>
    refreshSongs(library(...songs), asked, videos, NOW);

  it('updates YouTube’s facts and leaves the host’s title and tags alone', () => {
    const { library: after, broke } = run([song('a')], [video('a')]);
    expect(after.songs[0]).toMatchObject({
      title: 'Title a', artist: 'Queen', genres: ['Rock'], channel: 'New Channel', durationSec: 210, status: 'live', refreshedAt: NOW,
    });
    expect(after.lists[0]!.songIds).toEqual(['a']);
    expect(broke).toEqual([]);
  });

  it('marks a song broken when its video is gone, and drops the channel name', () => {
    const { library: after, broke } = run([song('a')], []);
    expect(after.songs[0]).toMatchObject({ status: 'broken', channel: '', durationSec: 200, refreshedAt: NOW });
    expect(broke.map((s) => s.id)).toEqual(['a']);
  });

  it('marks a song broken when its video is private, age-restricted or cannot be embedded', () => {
    const { broke } = run(
      [song('a'), song('b'), song('c')],
      [video('a', { isPublic: false }), video('b', { ageRestricted: true }), video('c', { embeddable: false })],
    );
    expect(broke.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('never makes a broken song live again, or counts it as newly broken', () => {
    const { library: after, broke } = run([song('a', { status: 'broken' }), song('b', { status: 'broken' })], [video('a')]);
    expect(after.songs.map((s) => s.status)).toEqual(['broken', 'broken']);
    expect(broke).toEqual([]);
  });

  it('does not touch a song that was not asked about', () => {
    const { library: after } = run([song('a'), song('b')], [video('a')], ['a']);
    expect(after.songs[1]).toMatchObject({ status: 'live', channel: 'Old Channel', refreshedAt: NOW - 40 * DAY });
  });

  it('keeps the length it had when YouTube gives none', () => {
    expect(run([song('a')], [video('a', { durationSec: 0 })]).library.songs[0]!.durationSec).toBe(200);
  });
});
