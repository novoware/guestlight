// Zustand stores fed by the ports. Components subscribe to slices, so a queue change does not
// re-render the whole screen.

import { create } from 'zustand';
import type { Room, Song, SongList } from '../../core/model';
import type { Auth, AuthUser } from '../../ports/Auth';
import type { LibraryStore } from '../../ports/LibraryStore';
import type { RoomSync } from '../../ports/RoomSync';

// ---- who is signed in ------------------------------------------------------------------

interface AuthState {
  user: AuthUser | null;
  ready: boolean; // false until the saved session has been checked
}
export const useAuthStore = create<AuthState>()(() => ({ user: null, ready: false }));

export function connectAuth(auth: Auth): () => void {
  return auth.onChange((user) => useAuthStore.setState({ user, ready: true }));
}

// ---- the live room ---------------------------------------------------------------------

interface RoomState {
  room: Room | null;
  // loading: waiting for the first snapshot; missing: no such room, or no access to it.
  status: 'idle' | 'loading' | 'ready' | 'missing' | 'error';
  error: string | null;
}
const initialRoom: RoomState = { room: null, status: 'idle', error: null };
export const useRoomStore = create<RoomState>()(() => initialRoom);

export function connectRoom(sync: RoomSync, code: string): () => void {
  useRoomStore.setState({ room: null, status: 'loading', error: null });
  const stop = sync.watch(
    code,
    (room) => useRoomStore.setState({ room, status: room ? 'ready' : 'missing', error: null }),
    (error) => useRoomStore.setState({ status: 'error', error: error.message }),
  );
  return () => {
    stop();
    useRoomStore.setState(initialRoom);
  };
}

// ---- the song library ------------------------------------------------------------------

interface LibraryState {
  songs: Song[];
  lists: SongList[];
  byId: ReadonlyMap<string, Song>;
  status: 'idle' | 'loading' | 'ready' | 'error';
  hostUid: string | null; // whose library this is (or is being loaded)
}
const initialLibrary: LibraryState = { songs: [], lists: [], byId: new Map(), status: 'idle', hostUid: null };
export const useLibraryStore = create<LibraryState>()(() => initialLibrary);

const show = (snapshot: { songs: Song[]; lists: SongList[] }): Partial<LibraryState> => ({
  songs: snapshot.songs,
  lists: snapshot.lists,
  byId: new Map(snapshot.songs.map((s) => [s.id, s])),
  status: 'ready',
});

// Loads a host's library. Does nothing if that host's library is already loaded or loading, so a
// screen that re-renders (the room store empties and refills while sign-in settles) does not
// read it twice. refreshLibrary is the way to load it again.
export async function loadLibrary(store: LibraryStore, hostUid: string): Promise<void> {
  const now = useLibraryStore.getState();
  if (now.hostUid === hostUid && (now.status === 'loading' || now.status === 'ready')) return;
  useLibraryStore.setState({ status: 'loading', hostUid });
  try {
    useLibraryStore.setState(show(await store.load(hostUid)));
  } catch {
    useLibraryStore.setState({ status: 'error' });
  }
}

export type RefreshOutcome = { ok: true; added: number; removed: number } | { ok: false };

// Loads the library again, for a guest who taps Refresh songs. The songs already on screen stay
// until the new ones arrive, and stay if they cannot be fetched.
export async function refreshLibrary(store: LibraryStore, hostUid: string): Promise<RefreshOutcome> {
  try {
    const snapshot = await store.load(hostUid);
    const before = useLibraryStore.getState().byId;
    const after = new Set(snapshot.songs.map((s) => s.id));
    const added = snapshot.songs.filter((s) => !before.has(s.id)).length;
    const removed = [...before.keys()].filter((id) => !after.has(id)).length;
    useLibraryStore.setState({ ...show(snapshot), hostUid });
    return { ok: true, added, removed };
  } catch {
    return { ok: false };
  }
}

export function resetStores(): void {
  useAuthStore.setState({ user: null, ready: false });
  useRoomStore.setState(initialRoom);
  useLibraryStore.setState(initialLibrary);
}
