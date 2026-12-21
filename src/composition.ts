// The composition root: the only place that wires real adapters to the ports the UI uses.
// Loaded lazily by App, so the home page does not download Firebase.

import { createFakePlayer } from './adapters/fake-player';
import { defaultFirebase } from './adapters/firebase-app';
import { createFirebaseAuth } from './adapters/firebase-auth';
import { createFirestoreRoomSync } from './adapters/firestore-room';
import { createStaticLibrary } from './adapters/static-library';
import { createYouTubePlayer } from './adapters/yt-player';
import type { LibrarySnapshot } from './ports/LibraryStore';
import starter from './data/starter-library.json';
import type { Ports } from './ui/ports';

let ports: Ports | undefined;

export function getPorts(): Ports {
  if (ports) return ports;
  const firebase = defaultFirebase();
  const auth = createFirebaseAuth(firebase.auth);
  ports = {
    auth,
    sync: createFirestoreRoomSync({ db: firebase.db, auth }),
    library: createStaticLibrary(starter as unknown as LibrarySnapshot),
    // VITE_FAKE_PLAYER=true swaps YouTube for a scriptable player, for end-to-end tests.
    createPlayer: (container) =>
      import.meta.env['VITE_FAKE_PLAYER'] === 'true' ? createFakePlayer() : createYouTubePlayer(container),
  };
  return ports;
}
