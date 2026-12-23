// Domain types shared by Stage, Remote and Studio. No logic and no imports: core stays pure.
// Times are milliseconds since the epoch (numbers), so core never touches Firebase's Timestamp;
// adapters convert at the edge.

export type Vocal = 'male' | 'female' | 'duet' | 'group';

export interface Song {
  id: string; // = YouTube videoId
  title: string;
  artist: string;
  artistKey: string; // normalizeArtist(artist)
  aliases?: string[];
  language: string;
  country?: string; // where the singer is from: "Taiwan", "Hong Kong" and "China" are separate
  artistImage?: string; // a headshot of the singer (Wikimedia), for the Browse screens
  genres: string[];
  decade?: string;
  vocal?: Vocal;
  durationSec: number;
  channel: string;
  addedAt: number;
  addedBy: 'host' | 'ai';
  status: 'live' | 'broken'; // broken = stopped embedding; hidden from guests
  refreshedAt: number; // YouTube data re-checked at least every 30 days
}

export interface SongList {
  id: string;
  name: string;
  songIds: string[];
}

export interface Singer {
  name: string;
  avatar: string;
  joinedAt: number;
}

export interface QueueItem {
  id: string;
  songId: string;
  singerUid: string;
  addedAt: number;
  source: 'library' | 'link';
  meta?: { title: string; channel: string; durationSec?: number }; // link items only; the length is unknown until Stage plays it
}

export interface HistoryEntry {
  songId: string;
  singerUid: string;
  endedAt: number;
}

export type NowState = 'playing' | 'paused' | 'next-up';

export interface NowPlaying {
  itemId: string;
  state: NowState;
  startedAt: number;
  offsetSec: number;
}

export interface ControlCommand {
  cmd: 'skip' | 'pause' | 'resume' | 'seek';
  arg?: number;
  itemId?: string; // a skip aimed at one song: ignored if that song is no longer playing
  seq: number;
  by: string;
}

export type Rotation = 'round-robin' | 'fifo';

export interface RoomSettings {
  rotation: Rotation;
  maxPerGuest: number;
  open: boolean;
  // Guest links. Rooms made before these existed have neither, so links are on and the limit is
  // 10 minutes (see core/linkSongs.ts).
  allowLinks?: boolean;
  maxLinkSec?: number;
}

export interface Room {
  code: string;
  hostUid: string;
  libraryVersion: number;
  singers: Record<string, Singer>;
  // Now Playing, in play order. While a song is on (any NowState), it is queue[0].
  queue: QueueItem[];
  counts: Record<string, number>; // queued songs per guest, including the one playing
  history: HistoryEntry[]; // last 50, oldest first
  now: NowPlaying | null;
  control: ControlCommand | null;
  settings: RoomSettings;
  banned: string[];
  started: boolean; // Stage's Start the party was pressed; Remote shows "waiting for the host" until then
  rev: number; // +1 on every change
  expiresAt: number; // 12 h after last activity
}

export interface Actor {
  uid: string;
  isHost: boolean;
}
