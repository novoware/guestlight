// Studio's composition root: wires the real adapters to the ports Studio uses. Loaded only when
// /studio opens, so the code that writes libraries never reaches Stage or Remote phones.

import { createClaudeCurator, DEFAULT_CLAUDE_MODEL } from './adapters/curator-claude';
import { createGeminiCurator, DEFAULT_GEMINI_MODEL } from './adapters/curator-gemini';
import { createOpenAiCurator, DEFAULT_OPENAI_MODEL } from './adapters/curator-openai';
import { createDriveBackup } from './adapters/drive-backup';
import { defaultFirebase } from './adapters/firebase-app';
import { createFirestoreGuestPicks } from './adapters/firestore-guest-picks';
import { createFirestoreLibraryWriter } from './adapters/firestore-library-writer';
import { createIndexedDbSettings } from './adapters/local-settings';
import { createWikipediaPhotos } from './adapters/wikipedia-photos';
import { createYouTubePlayer } from './adapters/yt-player';
import { createYouTubeData } from './adapters/yt-data';
import { getPorts } from './composition';
import type { StudioPorts } from './ui/studio/studioPorts';

// Saves text as a file through a temporary link. Spreadsheets get a byte-order mark so Excel
// reads titles in other alphabets correctly.
function download(filename: string, text: string, mime: string): void {
  const body = mime === 'text/csv' ? '﻿' + text : text;
  const url = URL.createObjectURL(new Blob([body], { type: mime + ';charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

const CURATORS = { gemini: createGeminiCurator, claude: createClaudeCurator, openai: createOpenAiCurator };

let ports: StudioPorts | undefined;

export function getStudioPorts(): StudioPorts {
  if (ports) return ports;
  ports = {
    auth: getPorts().auth,
    writer: createFirestoreLibraryWriter(defaultFirebase().db),
    newId: () => crypto.randomUUID().slice(0, 8),
    now: () => Date.now(),
    download,
    // Loaded on demand: the starter songs are only needed by a host with an empty library.
    picks: createFirestoreGuestPicks(defaultFirebase().db),
    settings: createIndexedDbSettings(),
    youtube: (apiKey) => createYouTubeData(apiKey),
    createPlayer: (container) => createYouTubePlayer(container),
    curator: (provider, apiKey, model) => CURATORS[provider](apiKey, model),
    aiDefaults: { gemini: DEFAULT_GEMINI_MODEL, claude: DEFAULT_CLAUDE_MODEL, openai: DEFAULT_OPENAI_MODEL },
    photos: createWikipediaPhotos(),
    backup: import.meta.env.VITE_GOOGLE_CLIENT_ID ? createDriveBackup(import.meta.env.VITE_GOOGLE_CLIENT_ID as string) : null,
    loadStarter: async () => JSON.stringify((await import('./data/starter-library.json')).default),
  };
  return ports;
}
