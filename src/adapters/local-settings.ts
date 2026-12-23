// LocalSettings in this browser's IndexedDB, in a database of its own (separate from the library
// cache, which phones also use). Holds Studio's API keys and search count; nothing here is ever
// sent to Firestore.

import type { LocalSettings } from '../ports/LocalSettings';

const STORE = 'settings';

export function createIndexedDbSettings(dbName = 'guestlight-studio'): LocalSettings {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  const run = async <T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = act(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  };

  return {
    // Reading never fails the screen: no storage means nothing saved.
    async get(name) {
      try {
        const value = await run<unknown>('readonly', (s) => s.get(name));
        return typeof value === 'string' ? value : undefined;
      } catch {
        return undefined;
      }
    },
    // Saving does fail loudly: the host must know a key was not kept.
    async set(name, value) {
      await run('readwrite', (s) => s.put(value, name));
    },
    async remove(name) {
      await run('readwrite', (s) => s.delete(name));
    },
  };
}
