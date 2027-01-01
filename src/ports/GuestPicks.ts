// Link songs the room sang to the end, kept for the host to review in Studio. They live under
// the host's own library and only that host can read or write them.

import type { GuestPick } from '../core/linkSongs';

export interface GuestPicks {
  // Stage: a link song was sung. Adds the pick, or counts it again if it is already there.
  record(hostUid: string, pick: GuestPick): Promise<void>;
  // Studio: the picks, most recently sung first.
  list(hostUid: string): Promise<GuestPick[]>;
  // Studio: the host has dealt with it (kept it in the library, or does not want it).
  dismiss(hostUid: string, id: string): Promise<void>;
  // Studio: deletes picks last sung before then. Their YouTube data may not be kept for longer.
  removeOlderThan(hostUid: string, before: number): Promise<void>;
}
