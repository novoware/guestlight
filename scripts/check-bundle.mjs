// Checks the built app against the size budget and the bundle-separation rule.
// Run after `npm run build`. Uses dist/.vite/manifest.json.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// Firebase's Firestore and Auth SDKs alone are about 170 KB gzipped, so the original 150 KB
// budget could not hold. Raised to 260 KB in Phase 4a, then to 300 KB in Phase 4b once Stage was
// measured with the real adapters (about 270 KB). 300 KB is the figure the design doc already uses
// for the whole app. Preact (about 58 KB smaller) stays the escape hatch.
const BUDGET_KB = 300;
const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));

// The modern entry. (The legacy build adds its own entries, which only old TV browsers load.)
const entryKey = 'index.html';
if (!manifest[entryKey]) throw new Error('No index.html entry in manifest');

const screens = {
  Stage: 'src/ui/stage/Stage.tsx',
  Remote: 'src/ui/remote/Remote.tsx',
  Studio: 'src/ui/studio/Studio.tsx',
};

// Every chunk file a screen loads: the entry, the screen, and their static imports.
function closure(roots) {
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    for (const dep of manifest[key]?.imports ?? []) visit(dep);
  };
  roots.forEach(visit);
  return [...seen].map((k) => manifest[k]);
}

const files = {};
let failed = false;

for (const [name, src] of Object.entries(screens)) {
  if (!manifest[src]) throw new Error(`Missing ${src} in manifest`);
  // Stage and Remote also load the composition chunk (Firebase and the other adapters).
  const roots = name === 'Studio' ? [entryKey, src] : [entryKey, src, 'src/composition.ts'];
  const chunks = closure(roots.filter((k) => manifest[k]));
  files[name] = new Set(chunks.map((c) => c.file));
  const bytes = chunks
    .filter((c) => c.file.endsWith('.js'))
    .reduce((sum, c) => sum + gzipSync(readFileSync(`dist/${c.file}`)).length, 0);
  const kb = bytes / 1024;
  const ok = kb <= BUDGET_KB;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${kb.toFixed(1)} KB gzipped (budget ${BUDGET_KB} KB)`);
  if (!ok) failed = true;
}

// Studio-only code must not be reachable from Stage or Remote.
const studioOnly = [...files.Studio].filter((f) => !files.Stage.has(f) && !files.Remote.has(f));
for (const name of ['Stage', 'Remote']) {
  const leaked = studioOnly.filter((f) => files[name].has(f));
  if (leaked.length) {
    console.log(`FAIL ${name} loads Studio chunks: ${leaked.join(', ')}`);
    failed = true;
  }
}
// Also guard by source: no Studio-owned module in the Stage/Remote closures.
for (const name of ['Stage', 'Remote']) {
  const bad = closure([entryKey, screens[name]]).filter((c) => /\/studio\//.test(c.src ?? ''));
  if (bad.length) {
    console.log(`FAIL ${name} includes Studio source: ${bad.map((c) => c.src).join(', ')}`);
    failed = true;
  }
}

// The YouTube Data API address must appear only in Studio's chunks: guests never search, and a
// guest's key-free phone has no business knowing it.
for (const name of ['Stage', 'Remote']) {
  const hit = [...files[name]].find((f) => f.endsWith('.js') && readFileSync(`dist/${f}`, 'utf8').includes('googleapis.com/youtube/v3'));
  if (hit) {
    console.log(`FAIL ${name} loads code that calls the YouTube Data API (${hit})`);
    failed = true;
  }
}

// Nor may the AI: its code and its addresses belong to Studio alone.
for (const name of ['Stage', 'Remote']) {
  for (const address of ['generativelanguage.googleapis.com', 'api.anthropic.com', 'api.openai.com']) {
    const hit = [...files[name]].find((f) => f.endsWith('.js') && readFileSync(`dist/${f}`, 'utf8').includes(address));
    if (hit) {
      console.log(`FAIL ${name} loads code that calls ${address} (${hit})`);
      failed = true;
    }
  }
}

// Nor may the AI libraries be precached: every guest's phone would download them.
const sw = readFileSync('dist/sw.js', 'utf8');
for (const file of readdirSync('dist/assets').filter((f) => f.endsWith('.js') && !f.includes('-legacy'))) {
  const text = readFileSync(`dist/assets/${file}`, 'utf8');
  const ai = ['generativelanguage.googleapis.com', 'api.anthropic.com', 'api.openai.com'].some((a) => text.includes(a));
  if (ai && sw.includes(file)) {
    console.log(`FAIL the offline cache includes an AI library (${file})`);
    failed = true;
  }
}

// Singer photos are looked up only from Studio.
for (const name of ['Stage', 'Remote']) {
  const hit = [...files[name]].find((f) => f.endsWith('.js') && readFileSync(`dist/${f}`, 'utf8').includes('.wikipedia.org/w/api.php'));
  if (hit) {
    console.log(`FAIL ${name} loads code that looks up singers on Wikipedia (${hit})`);
    failed = true;
  }
}

// The end-to-end test hooks must never ship: no scripted player global, no fixture library.
import { readdirSync } from 'node:fs';
const jsFiles = readdirSync('dist/assets').filter((f) => f.endsWith('.js'));
for (const marker of ['__guestlightPlayer', 'E2E Karaoke']) {
  const hit = jsFiles.find((f) => readFileSync(`dist/assets/${f}`, 'utf8').includes(marker));
  if (hit) {
    console.log(`FAIL test-only code "${marker}" is in the production bundle (${hit})`);
    failed = true;
  }
}
if (!failed) console.log('ok   no end-to-end test hooks in the production bundle');

process.exit(failed ? 1 : 0);
