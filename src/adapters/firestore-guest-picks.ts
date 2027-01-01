import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, runTransaction, where, type Firestore } from 'firebase/firestore';
import { mergePick, type GuestPick } from '../core/linkSongs';
import type { GuestPicks } from '../ports/GuestPicks';

const LIST_LIMIT = 100;

// A pick is a small document at libraries/{hostUid}/picks/{videoId}: 1 read and 1 write when a
// link song is sung, and one read per pick when the host opens the inbox.
export function createFirestoreGuestPicks(db: Firestore): GuestPicks {
  const pickDoc = (hostUid: string, id: string) => doc(db, 'libraries', hostUid, 'picks', id);

  return {
    async record(hostUid, pick) {
      await runTransaction(db, async (tx) => {
        const ref = pickDoc(hostUid, pick.id);
        const existing = await tx.get(ref);
        tx.set(ref, plain(existing.exists() ? mergePick(existing.data() as GuestPick, pick) : pick));
      });
    },
    async list(hostUid) {
      const snap = await getDocs(query(collection(db, 'libraries', hostUid, 'picks'), orderBy('sungAt', 'desc'), limit(LIST_LIMIT)));
      return snap.docs.map((d) => d.data() as GuestPick);
    },
    async dismiss(hostUid, id) {
      await deleteDoc(pickDoc(hostUid, id));
    },
    // Reads only the picks that are due, so this costs next to nothing when there are none.
    async removeOlderThan(hostUid, before) {
      const old = await getDocs(query(collection(db, 'libraries', hostUid, 'picks'), where('sungAt', '<', before), limit(LIST_LIMIT)));
      await Promise.all(old.docs.map((d) => deleteDoc(d.ref)));
    },
  };
}

// Firestore refuses undefined values; a JSON round trip drops them.
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
