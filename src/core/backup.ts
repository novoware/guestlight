// What goes into a backup of the library, and which old backups to let go.

import type { LibraryData } from './libraryEdit';
import { libraryToJson } from './libraryTransfer';

export const KEPT_BACKUPS = 10;

export interface BackupFile {
  id: string;
  name: string;
  createdAt: number;
}

export const newestFirst = (files: readonly BackupFile[]): BackupFile[] => [...files].sort((a, b) => b.createdAt - a.createdAt);

export const oldBackups = (files: readonly BackupFile[]): BackupFile[] => newestFirst(files).slice(KEPT_BACKUPS);

// A backup may sit in Drive for longer than YouTube's data may be kept, so it leaves out the
// channel name and length. refreshedAt 0 makes Studio ask for them again after a restore.
export function backupText(library: LibraryData): string {
  return libraryToJson({ ...library, songs: library.songs.map((s) => ({ ...s, channel: '', durationSec: 0, refreshedAt: 0 })) });
}
