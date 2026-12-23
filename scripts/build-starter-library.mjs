// Builds src/data/starter-library.json: the 30 starter songs, each matched to a karaoke video.
//
//   npm run build:starter-library            find, verify and write the file
//   npm run build:starter-library -- --dry   find and verify, print the picks, write nothing
//
// Every video ID comes from a YouTube API response (search.list) and is verified with
// videos.list (embeddable, public, not age-restricted, 2 to 8 minutes). Nothing in this
// script, and nothing from an AI, supplies an ID. The key is read from VITE_YOUTUBE_API_KEY
// (npm runs this with --env-file=.env.local) and is never printed.
//
// API answers are cached in scripts/.cache/, so re-running to adjust the scoring costs no quota.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normalizeArtist } from '../src/core/library.ts';

const dry = process.argv.includes('--dry');
const KEY = process.env.VITE_YOUTUBE_API_KEY;
if (!KEY) {
  console.error('VITE_YOUTUBE_API_KEY is not set. Put it in .env.local (see .env.local.example).');
  process.exit(1);
}

const API = 'https://www.googleapis.com/youtube/v3';
// The browser key is restricted to localhost and the Pages domain, so identify as localhost.
const HEADERS = { Referer: 'http://localhost:5173/' };
const CACHE = new URL('./.cache/', import.meta.url);
mkdirSync(CACHE, { recursive: true });

// A cached GET. The cache file name hashes the URL without the key, and nothing logs the URL.
async function api(path, params) {
  const query = new URLSearchParams(params);
  const id = createHash('sha256').update(path + '?' + query).digest('hex').slice(0, 24);
  const file = new URL(`${id}.json`, CACHE);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  query.set('key', KEY);
  const res = await fetch(`${API}/${path}?${query}`, { headers: HEADERS });
  const body = await res.json();
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason ?? 'unknown';
    throw new Error(`YouTube API ${path} failed: HTTP ${res.status} (${reason}) ${body?.error?.message ?? ''}`);
  }
  writeFileSync(file, JSON.stringify(body));
  return body;
}

const KARAOKE = /karaoke|\bktv\b|instrumental|backing track|minus one|sing[ -]?along|伴奏|カラオケ|노래방|반주/i;
// Not a plain full-band karaoke track: covers, live, piano-only, transposed keys, tracks with the singer's voice.
const BAD = /\bcover\b|\blive\b|reaction|tutorial|lesson|piano (version|karaoke|instrumental)|guitar|remix|\bmv\b|official video|nightcore|8d audio|slowed|lead vocals?|with vocals?|\b(male|female|lower|higher|low|high) key\b|\b[+-]\d+ (semitones?|keys?)\b/i;
const KNOWN_KARAOKE_CHANNELS = /sing king|karaoke version|karafun|stingray|zoom karaoke|karaoke hits|sunfly|ktv|karaoke channel|musisi|lyric/i;
const words = (text) => (text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]{3,}/gu) ?? []);

function seconds(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? '');
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

function judge(song, video) {
  const title = video.snippet.title;
  const duration = seconds(video.contentDetails.duration);
  const reasons = [];
  if (!video.status.embeddable) reasons.push('not embeddable');
  if (video.status.privacyStatus !== 'public') reasons.push('not public');
  if (video.contentDetails.contentRating?.ytRating === 'ytAgeRestricted') reasons.push('age-restricted');
  const region = video.contentDetails.regionRestriction;
  if (region?.blocked?.some((c) => c === 'PH' || c === 'US')) reasons.push('blocked in PH/US');
  if (region?.allowed && !(region.allowed.includes('PH') && region.allowed.includes('US'))) reasons.push('not allowed in PH/US');
  if (duration < 120 || duration > 480) reasons.push(`duration ${Math.round(duration)}s`);
  if (!KARAOKE.test(title) && !KNOWN_KARAOKE_CHANNELS.test(video.snippet.channelTitle)) reasons.push('no karaoke wording');
  if (BAD.test(title)) reasons.push('looks like a cover, live or music video');

  // Does the video name this song? Latin titles: most of the title words. Others: the whole title.
  const wanted = words(song.title);
  const have = new Set(words(title));
  const hit = wanted.length ? wanted.filter((w) => have.has(w)).length / wanted.length : title.includes(song.title) ? 1 : 0;
  const nonLatin = wanted.length === 0 || /[^\u0000-ɏ]/.test(song.title);
  if (nonLatin ? !title.includes(song.title) && !(song.searchHint && words(song.searchHint).some((w) => have.has(w))) : hit < 0.6) {
    reasons.push('title does not match');
  }

  const artistWords = words(song.artist);
  const artistHit = artistWords.some((w) => have.has(w) || words(video.snippet.channelTitle).includes(w));
  const views = Number(video.statistics?.viewCount ?? 0);
  const score =
    (KARAOKE.test(title) ? 3 : 0) +
    (KNOWN_KARAOKE_CHANNELS.test(video.snippet.channelTitle) ? 2 : 0) +
    (artistHit ? 1.5 : 0) +
    hit * 2 +
    Math.log10(views + 10) * 0.5;
  return { ok: reasons.length === 0, reasons, score, duration, views };
}

async function pick(song) {
  const q = `${song.searchHint ?? `${song.artist} ${song.title}`} karaoke`;
  const found = await api('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '8', q });
  const ids = (found.items ?? []).map((i) => i.id.videoId).filter(Boolean);
  if (ids.length === 0) return { song, candidates: [] };
  const details = await api('videos', { part: 'snippet,contentDetails,status,statistics', id: ids.join(',') });
  const candidates = (details.items ?? []).map((video) => ({ video, ...judge(song, video) }));
  candidates.sort((a, b) => Number(b.ok) - Number(a.ok) || b.score - a.score);
  return { song, candidates };
}

const songs = JSON.parse(readFileSync(new URL('./starter-songs.json', import.meta.url), 'utf8'));
// Singer photos, from scripts/build-artist-images.mjs (optional).
const imagesFile = new URL('./artist-images.json', import.meta.url);
const artistImages = existsSync(imagesFile) ? JSON.parse(readFileSync(imagesFile, 'utf8')) : {};
const now = Date.now();
const library = [];
const problems = [];

for (const song of songs) {
  const { candidates } = await pick(song);
  const best = candidates.find((c) => c.ok);
  const mins = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  if (!best) {
    problems.push(song);
    console.log(`MISSING  ${song.artist} - ${song.title}`);
    for (const c of candidates.slice(0, 3)) console.log(`           x ${c.video.snippet.title} [${c.reasons.join('; ')}]`);
    continue;
  }
  const v = best.video;
  console.log(`ok       ${song.artist} - ${song.title}\n           ${v.snippet.title} | ${v.snippet.channelTitle} | ${mins(best.duration)} | ${best.views.toLocaleString('en')} views | https://youtu.be/${v.id}`);
  library.push({
    id: v.id,
    title: song.title,
    artist: song.artist,
    artistKey: normalizeArtist(song.artist),
    language: song.language,
    country: song.country,
    artistImage: artistImages[song.artist],
    genres: song.genres,
    decade: song.decade,
    vocal: song.vocal,
    durationSec: Math.round(best.duration),
    channel: v.snippet.channelTitle,
    addedAt: now,
    addedBy: 'host',
    status: 'live',
    refreshedAt: now,
  });
}

console.log(`\n${library.length} of ${songs.length} songs matched${problems.length ? `; ${problems.length} missing` : ''}.`);
if (dry) {
  console.log('Dry run: nothing written.');
} else if (problems.length) {
  console.log('Not writing the library while songs are missing. Fix the list or the scoring and run again (answers are cached).');
  process.exitCode = 1;
} else {
  writeFileSync(new URL('../src/data/starter-library.json', import.meta.url), JSON.stringify({ version: 1, songs: library, lists: [] }, null, 2) + '\n');
  console.log('Wrote src/data/starter-library.json');
}
