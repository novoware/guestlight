// The host's song library. Phone and Stage read it; only Studio writes (Phase 5b). A library
// belongs to one host, so loading it takes the host's uid (the room's hostUid on a phone,
// the signed-in host's own uid on Stage).

import type { Artist, Song, SongList } from '../core/model';

export interface LibrarySnapshot {
  version: number;
  songs: Song[];
  artists?: Artist[];
  lists: SongList[];
}

export interface LibraryStore {
  load(hostUid: string): Promise<LibrarySnapshot>;
}
