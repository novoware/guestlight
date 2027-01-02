// The ports Studio is given. Studio has its own small set (instead of joining the Stage and
// Remote ports) so the code that publishes libraries is built only when /studio opens.

import { createContext, useContext, type ReactNode } from 'react';
import type { Auth } from '../../ports/Auth';
import type { Backup } from '../../ports/Backup';
import type { AiProvider, Curator } from '../../ports/Curator';
import type { GuestPicks } from '../../ports/GuestPicks';
import type { LibraryWriter } from '../../ports/LibraryWriter';
import type { LocalSettings } from '../../ports/LocalSettings';
import type { Player } from '../../ports/Player';
import type { SingerPhotos } from '../../ports/SingerPhotos';
import type { YouTubeData } from '../../ports/YouTubeData';

export interface StudioPorts {
  auth: Auth;
  writer: LibraryWriter;
  newId(): string; // ids for new lists
  now(): number;
  download(filename: string, text: string, mime: string): void; // saves text as a file
  loadStarter(): Promise<string>; // the bundled starter library, as JSON text
  picks: GuestPicks; // link songs the room sang, for the host to review
  settings: LocalSettings; // this browser's private values: API key, search count
  youtube(apiKey: string): YouTubeData; // the Data API, called with the host's own key
  createPlayer(container: HTMLElement): Player; // the preview player
  curator(provider: AiProvider, apiKey: string, model: string): Curator; // called with the host's own key
  aiDefaults: Record<AiProvider, string>; // each provider's model until the host names another
  photos: SingerPhotos; // singers' headshots on Wikipedia
  backup: Backup | null; // null when this copy of the app has no Google client id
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
