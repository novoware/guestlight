// Puts the 30 starter songs into the LOCAL Firebase emulator as a host's library, so the app
// can be tried against a library that comes from Firestore. Emulator only: the address is fixed
// to 127.0.0.1 and this script never talks to the live project.
//
//   npm run emulators                       (in another terminal)
//   npm run seed:library -- <hostUid>       the uid is in the emulator UI (http://localhost:4000, Authentication)
//
// Writes libraries/{hostUid} and libraries/{hostUid}/chunks/{n} with the emulator's owner token,
// which skips the security rules. Running it again replaces the library and raises the version.

import { readFileSync } from 'node:fs';
import { packLibrary } from '../src/core/libraryChunks.ts';

const hostUid = process.argv[2];
if (!hostUid || hostUid.startsWith('-')) {
  console.error('Usage: npm run seed:library -- <hostUid>\nThe host uid is shown under Authentication in the emulator UI, http://localhost:4000');
  process.exit(1);
}

const DOCS = 'http://127.0.0.1:8080/v1/projects/demo-guestlight/databases/(default)/documents';
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

// JavaScript value -> Firestore REST value.
function toValue(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
}
const toFields = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toValue(v)]));

async function put(path, data) {
  const res = await fetch(`${DOCS}/${path}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: toFields(data) }) });
  if (!res.ok) throw new Error(`Could not write ${path}: ${res.status} ${await res.text()}. Is the emulator running (npm run emulators)?`);
}

const starter = JSON.parse(readFileSync(new URL('../src/data/starter-library.json', import.meta.url), 'utf8'));
// Songs are stamped as just refreshed, so a library seeded today does not look stale.
const now = Date.now();
const songs = starter.songs.map((s) => ({ ...s, refreshedAt: now, addedAt: now }));

const existing = await fetch(`${DOCS}/libraries/${hostUid}`, { headers: HEADERS });
const previous = existing.ok ? Number((await existing.json()).fields?.version?.integerValue ?? 0) : 0;
const version = previous + 1;

const { index, chunks } = packLibrary(songs, starter.lists, version);
for (const [n, chunk] of chunks.entries()) await put(`libraries/${hostUid}/chunks/${n}`, chunk);
await put(`libraries/${hostUid}`, index); // the index last, so a phone never sees a version whose chunks are missing
console.log(`Seeded ${songs.length} songs in ${chunks.length} chunk(s) for host ${hostUid}, version ${version}.`);
