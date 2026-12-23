// The composition root: the only place that wires real adapters to the ports the UI uses.
// Loaded lazily by App, so the home page does not download Firebase.

import { createFakePlayer } from './adapters/fake-player';
import { defaultFirebase } from './adapters/firebase-app';
import { createFirebaseAuth } from './adapters/firebase-auth';
import { createFirestoreLibrary } from './adapters/firestore-library';
import { createIndexedDbLibraryCache } from './adapters/library-cache';
import { createFirestoreRoomSync } from './adapters/firestore-room';
import { createStaticLibrary } from './adapters/static-library';
import { createYouTubePlayer } from './adapters/yt-player';
import type { LibrarySnapshot, LibraryStore } from './ports/LibraryStore';
import starter from './data/starter-library.json';
import type { Ports } from './ui/ports';

// The fixture library for end-to-end runs. Imported lazily, and only when __E2E__ is true, so it
// is not in the production bundle.
function createE2eLibrary(): LibraryStore {
  return {
    async load(hostUid) {
      const fixture = (await import('./data/e2e-library.json')).default as unknown as LibrarySnapshot;
      return createStaticLibrary(fixture).load(hostUid);
    },
  };
}

let ports: Ports | undefined;

export function getPorts(): Ports {
  if (ports) return ports;
  const firebase = defaultFirebase();
  const auth = createFirebaseAuth(firebase.auth);
  ports = {
    auth,
    sync: createFirestoreRoomSync({ db: firebase.db, auth }),
    // The host's library from Firestore, cached on the device. Until a host has published one
    // (Studio, Phase 5b) the bundled starter songs are used.
    library: __E2E__
      ? createE2eLibrary()
      : createFirestoreLibrary({
          db: firebase.db,
          cache: createIndexedDbLibraryCache(),
          fallback: createStaticLibrary(starter as unknown as LibrarySnapshot),
        }),
    createPlayer: (container) => {
      if (__E2E__) {
        // The end-to-end build swaps YouTube for a scripted player the test can reach.
        const fake = createFakePlayer();
        window.__guestlightPlayer = fake;
        return fake;
      }
      return createYouTubePlayer(container);
    },
  };
  return ports;
}
