// The ports the UI is given. Screens read them from here and never import an adapter, so
// Firebase, YouTube and the rest stay behind the interfaces. src/composition.ts builds the real ones.

import { createContext, useContext, type ReactNode } from 'react';
import type { Auth } from '../ports/Auth';
import type { GuestPicks } from '../ports/GuestPicks';
import type { LibraryStore } from '../ports/LibraryStore';
import type { LinkLookup } from '../ports/LinkLookup';
import type { Player } from '../ports/Player';
import type { RoomSync } from '../ports/RoomSync';

export interface Ports {
  auth: Auth;
  sync: RoomSync;
  library: LibraryStore;
  links: LinkLookup; // Remote: checks a pasted YouTube link (no key)
  picks: GuestPicks; // Stage: hands sung link songs to the host's inbox
  // Creates the one YouTube player inside `container`. Called once, from the Start the party tap.
  createPlayer(container: HTMLElement): Player;
}

const PortsContext = createContext<Ports | null>(null);

export function PortsProvider({ ports, children }: { ports: Ports; children: ReactNode }) {
  return <PortsContext.Provider value={ports}>{children}</PortsContext.Provider>;
}

export function usePorts(): Ports {
  const ports = useContext(PortsContext);
  if (!ports) throw new Error('usePorts must be used inside <PortsProvider>');
  return ports;
}
