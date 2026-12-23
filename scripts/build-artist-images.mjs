// Finds a headshot for each starter-library singer on Wikipedia and writes the image URLs to
//
//   scripts/artist-images.json                (singer -> URL; build-starter-library.mjs reads it)
//   src/data/starter-library.json             (each song gets its singer's `artistImage`)
//
//   npm run build:artist-images
//
// It sends only public singer names to Wikipedia's page-summary API and takes the lead photo's
// thumbnail. No key is needed. A singer with no photo is left out, and the app draws their
// initials instead. Review the URLs before committing: a wrong page can give a wrong face.

import { readFileSync, writeFileSync } from 'node:fs';

const songs = JSON.parse(readFileSync(new URL('./starter-songs.json', import.meta.url), 'utf8'));
const libraryFile = new URL('../src/data/starter-library.json', import.meta.url);
const outFile = new URL('./artist-images.json', import.meta.url);

// Wikipedia page titles where the singer's name alone would land on the wrong page.
const PAGE = {
  Queen: 'Queen (band)',
  Journey: 'Journey (band)',
  Eraserheads: 'Eraserheads',
  Moonstar88: 'Moonstar88',
  Kamikazee: 'Kamikazee (band)',
  BTS: 'BTS',
  PSY: 'Psy',
  ABBA: 'ABBA',
  'Kenshi Yonezu': 'Kenshi Yonezu',
  'Mark Ronson': 'Mark Ronson',
  'Teresa Teng': 'Teresa Teng',
  'Basil Valdez': 'Basil Valdez',
};

const artists = [...new Set(songs.map((s) => s.artist))];
const images = {};
for (const artist of artists) {
  const title = PAGE[artist] ?? artist;
  const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`, {
    headers: { 'User-Agent': 'GuestLightLibraryBuilder/1.0 (karaoke app; build script)', Accept: 'application/json' },
  });
  if (!res.ok) {
    console.log(`missing  ${artist} (${res.status})`);
    continue;
  }
  const page = await res.json();
  if (page.type === 'disambiguation' || !page.thumbnail?.source) {
    console.log(`missing  ${artist} (${page.type === 'disambiguation' ? 'disambiguation page' : 'no photo'})`);
    continue;
  }
  images[artist] = page.thumbnail.source;
  console.log(`ok       ${artist} -> ${page.title}`);
  await new Promise((r) => setTimeout(r, 300)); // be gentle
}

writeFileSync(outFile, JSON.stringify(images, null, 2) + '\n');
const library = JSON.parse(readFileSync(libraryFile, 'utf8'));
for (const s of library.songs) {
  if (images[s.artist]) s.artistImage = images[s.artist];
  else delete s.artistImage;
}
writeFileSync(libraryFile, JSON.stringify(library, null, 2) + '\n');
console.log(`\n${Object.keys(images).length} of ${artists.length} singers have a photo.`);
