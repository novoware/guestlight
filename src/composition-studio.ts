// Studio's composition root: wires the real adapters to the ports Studio uses. Loaded only when
// /studio opens, so the code that writes libraries never reaches Stage or Remote phones.

import { createGeminiCurator, DEFAULT_GEMINI_MODEL } from './adapters/curator-gemini';
import { defaultFirebase } from './adapters/firebase-app';
import { createFirestoreGuestPicks } from './adapters/firestore-guest-picks';
import { createFirestoreLibraryWriter } from './adapters/firestore-library-writer';
import { createIndexedDbSettings } from './adapters/local-settings';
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
    curator: (apiKey, model) => createGeminiCurator(apiKey, model),
    defaultModel: DEFAULT_GEMINI_MODEL,
    loadStarter: async () => JSON.stringify((await import('./data/starter-library.json')).default),
  };
  return ports;
}
