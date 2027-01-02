// Copies of the library in the host's own cloud storage. Studio only.

import type { BackupFile } from '../core/backup';

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

export interface Backup {
  // Gets ready to ask for access, so that connect() can answer a click at once.
  prepare(): Promise<void>;
  // Asks for access if it is not held. Call it straight from a click: it may open a window,
  // which the browser blocks otherwise.
  connect(): Promise<void>;
  save(name: string, text: string): Promise<void>;
  list(): Promise<BackupFile[]>;
  read(id: string): Promise<string>;
  remove(id: string): Promise<void>;
}
