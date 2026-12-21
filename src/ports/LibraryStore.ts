// The host's song library. Phone and Stage read it; only Studio writes (Phase 5).

import type { Song, SongList } from '../core/model';

export interface LibrarySnapshot {
  version: number;
  songs: Song[];
  lists: SongList[];
}

export interface LibraryStore {
  load(): Promise<LibrarySnapshot>;
}
