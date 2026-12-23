import type { Song } from '../core/model';
import { createStaticLibrary } from './static-library';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const song = (id: string, ageDays: number): Song => ({
  id,
  title: id,
  artist: 'A',
  artistKey: 'a',
  language: 'English',
  genres: [],
  durationSec: 200,
  channel: 'c',
  addedAt: 0,
  addedBy: 'host',
  status: 'live',
  refreshedAt: NOW - ageDays * DAY,
});

describe('createStaticLibrary', () => {
  it('serves the bundled songs', async () => {
    const lib = createStaticLibrary({ version: 3, songs: [song('a', 1), song('b', 29)], lists: [] }, () => NOW);
    const snap = await lib.load('host');
    expect(snap.version).toBe(3);
    expect(snap.songs.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('leaves out songs whose YouTube data is older than 30 days, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lib = createStaticLibrary({ version: 1, songs: [song('fresh', 5), song('old', 31)], lists: [] }, () => NOW);
    expect((await lib.load('host')).songs.map((s) => s.id)).toEqual(['fresh']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('build:starter-library'));
    warn.mockRestore();
  });
});
