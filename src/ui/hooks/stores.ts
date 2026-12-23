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
}
const initialLibrary: LibraryState = { songs: [], lists: [], byId: new Map(), status: 'idle' };
export const useLibraryStore = create<LibraryState>()(() => initialLibrary);

export async function loadLibrary(store: LibraryStore, hostUid: string): Promise<void> {
  useLibraryStore.setState({ status: 'loading' });
  try {
    const snapshot = await store.load(hostUid);
    useLibraryStore.setState({
      songs: snapshot.songs,
      lists: snapshot.lists,
      byId: new Map(snapshot.songs.map((s) => [s.id, s])),
      status: 'ready',
    });
  } catch {
    useLibraryStore.setState({ status: 'error' });
  }
}

export function resetStores(): void {
  useAuthStore.setState({ user: null, ready: false });
  useRoomStore.setState(initialRoom);
  useLibraryStore.setState(initialLibrary);
}
