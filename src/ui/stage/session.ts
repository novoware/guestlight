// The party Stage was running, remembered on this device so a TV reload redraws the same QR.
// The join key lives only here and in the QR link: the room keeps just its hash.

import { isValidJoinKey, isValidRoomCode } from '../../core/roomCode';

const KEY = 'guestlight.stage.session';

export interface StageSession {
  code: string;
  joinKey: string;
}

export function loadSession(storage: Storage = localStorage): StageSession | null {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StageSession>;
    return typeof value.code === 'string' && typeof value.joinKey === 'string' && isValidRoomCode(value.code) && isValidJoinKey(value.joinKey)
      ? { code: value.code, joinKey: value.joinKey }
      : null;
  } catch {
    return null;
  }
}

export function saveSession(session: StageSession, storage: Storage = localStorage): void {
  storage.setItem(KEY, JSON.stringify(session));
}

export function clearSession(storage: Storage = localStorage): void {
  storage.removeItem(KEY);
}
