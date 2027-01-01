// What Studio reports about a library: where it is thin, and singers filed under two names.
// Counted here, so the reports need no AI.

import { creditsOf } from './artists';
import { normalizeArtist } from './library';
import type { Song, Vocal } from './model';

export type LanguageCount = { language: string; total: number; untagged: number } & Record<Vocal, number>;

export function languageCounts(songs: readonly Song[]): LanguageCount[] {
  const rows = new Map<string, LanguageCount>();
  for (const s of songs) {
    if (s.status !== 'live') continue;
    const row = rows.get(s.language) ?? { language: s.language, total: 0, male: 0, female: 0, duet: 0, group: 0, untagged: 0 };
    row.total += 1;
    row[s.vocal ?? 'untagged'] += 1;
    rows.set(s.language, row);
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.language.localeCompare(b.language));
}

const FEW_SONGS = 10;
const FEW_DUETS = 5;

export interface ThinSpot {
  text: string;
  ask: string; // what to ask the curator for
}

export function thinSpots(counts: readonly LanguageCount[]): ThinSpot[] {
  return counts.flatMap(({ language, total, duet }) => {
    if (!language) return [];
    if (total < FEW_SONGS) {
      return [{ text: `Only ${total} ${language} ${total === 1 ? 'song' : 'songs'}`, ask: `10 popular ${language} songs` }];
    }
    if (duet < FEW_DUETS) {
      return [{ text: `Only ${duet} ${language} ${duet === 1 ? 'duet' : 'duets'}`, ask: `10 ${language} duets` }];
    }
    return [];
  });
}

// Groups of names that look like one singer: the same but for spacing, or one of them saved as
// another song's alias. The host decides whether to merge.
export function sameSingers(songs: readonly Song[]): string[][] {
  const squeeze = (name: string) => normalizeArtist(name).replace(/\s/g, '');
  const parent = new Map<string, string>();
  const root = (key: string): string => {
    const up = parent.get(key) ?? key;
    return up === key ? key : root(up);
  };
  const credited = songs.flatMap((song) => creditsOf(song).map((singer) => ({ song, singer })));
  const singers = new Set(credited.map(({ singer }) => squeeze(singer.name)));
  for (const { song, singer } of credited) {
    for (const alias of [...(singer.aliases ?? []), ...(song.aliases ?? [])]) {
      const other = squeeze(alias);
      const [a, b] = [root(squeeze(singer.name)), root(other)];
      if (singers.has(other) && a !== b) parent.set(a, b);
    }
  }
  const groups = new Map<string, Set<string>>();
  for (const { singer } of credited) {
    const key = root(squeeze(singer.name));
    groups.set(key, (groups.get(key) ?? new Set()).add(singer.name));
  }
  return [...groups.values()].filter((g) => g.size > 1).map((g) => [...g].sort((a, b) => a.localeCompare(b)));
}
