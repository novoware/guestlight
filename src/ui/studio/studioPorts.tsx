// The ports Studio is given. Studio has its own small set (instead of joining the Stage and
// Remote ports) so the code that publishes libraries is built only when /studio opens.

import { createContext, useContext, type ReactNode } from 'react';
import type { Auth } from '../../ports/Auth';
import type { LibraryWriter } from '../../ports/LibraryWriter';

export interface StudioPorts {
  auth: Auth;
  writer: LibraryWriter;
  newId(): string; // ids for new lists
  now(): number;
  download(filename: string, text: string, mime: string): void; // saves text as a file
  loadStarter(): Promise<string>; // the bundled starter library, as JSON text
}

const StudioPortsContext = createContext<StudioPorts | null>(null);

export function StudioPortsProvider({ ports, children }: { ports: StudioPorts; children: ReactNode }) {
  return <StudioPortsContext.Provider value={ports}>{children}</StudioPortsContext.Provider>;
}

export function useStudioPorts(): StudioPorts {
  const ports = useContext(StudioPortsContext);
  if (!ports) throw new Error('useStudioPorts must be used inside <StudioPortsProvider>');
  return ports;
}
