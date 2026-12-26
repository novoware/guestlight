// What Studio does with a video YouTube has described: can it be used, what to call the song,
// and the song record it becomes. Only reads the facts it is given; fetching them is the
// YouTubeData port's job.

import { normalizeArtist } from './library';
import type { Song, Vocal } from './model';
import { canonicalTag, canonicalTags, DEFAULT_GENRES, DEFAULT_LANGUAGES } from './taxonomy';

// The facts about one video, as the YouTube Data API reports them.
export interface YouTubeVideo {
  id: string;
  title: string;
  channel: string;
  durationSec: number;
  embeddable: boolean;
  ageRestricted: boolean;
  isPublic: boolean; // privacyStatus is "public"
  isLive: boolean; // a live stream or an upcoming premiere
}

export type VideoProblem = 'not-embeddable' | 'age-restricted' | 'not-public' | 'live' | 'no-duration' | 'too-long';

export const DEFAULT_MAX_SEC = 600; // karaoke songs rarely run past 10 minutes

// "PT4M13S" -> 253. YouTube's lengths are ISO 8601 durations. Days appear on very long streams.
export function parseIsoDuration(text: string | undefined): number | null {
  if (!text) return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text);
  if (!match || match.slice(1).every((part) => part === undefined)) return null;
  const [d, h, m, s] = match.slice(1).map((part) => Number(part ?? 0)) as [number, number, number, number];
  return d * 86_400 + h * 3_600 + m * 60 + s;
}

export function videoProblem(video: YouTubeVideo, maxSec: number = DEFAULT_MAX_SEC): VideoProblem | null {
  if (!video.embeddable) return 'not-embeddable';
  if (video.ageRestricted) return 'age-restricted';
  if (!video.isPublic) return 'not-public';
  if (video.isLive) return 'live';
  if (video.durationSec <= 0) return 'no-duration';
  if (video.durationSec > maxSec) return 'too-long';
  return null;
}

export function describeProblem(problem: VideoProblem): string {
  switch (problem) {
    case 'not-embeddable':
      return 'The owner does not allow this video to play outside YouTube, so it cannot be used.';
    case 'age-restricted':
      return 'This video is age-restricted, so it cannot play here.';
    case 'not-public':
      return 'This video is not public, so it cannot be used.';
    case 'live':
      return 'This is a live stream or an upcoming premiere, not a finished video.';
    case 'no-duration':
      return 'This video has no length, so it cannot be used.';
    case 'too-long':
      return 'This video is too long for a karaoke song.';
  }
}

// Words that say "this is a karaoke version", in the languages guests sing in.
const KARAOKE_WORDS =
  /(karaoke|\bktv\b|instrumental|lyrics|backing track|minus one|sing ?along|卡拉|伴奏|伴唱|カラオケ|オフボーカル|가라오케|노래방|반주)/i;

export function looksLikeKaraoke(title: string): boolean {
  return KARAOKE_WORDS.test(title);
}

export interface SongDraft {
  title: string;
  artist: string;
  language: string;
  genres: string[];
  country?: string;
  decade?: string;
  vocal?: Vocal;
  aliases?: string[];
}

// Brackets that only say "karaoke version", never "(Live)" or "(Remix)".
const NOISE_BRACKET = /\s*[(\[【][^)\]】]*(?:karaoke|ktv|instrumental|lyrics|backing track|minus one|sing ?along|卡拉|伴奏|カラオケ|가라오케|노래방|반주)[^)\]】]*[)\]】]/gi;
const NOISE_TAIL = /\s+[-–—|:]\s*[^-–—|:]*(?:karaoke|ktv|instrumental|lyrics|backing track|minus one|sing ?along|卡拉|伴奏|カラオケ|가라오케|노래방|반주)[^-–—|:]*$/i;
const NOISE_WORDS = /\b(?:karaoke|ktv)\b(?:\s+version)?|卡拉\s?OK|カラオケ|가라오케|노래방/gi;

function cleanTitle(raw: string): string {
  let text = raw.replace(NOISE_BRACKET, '');
  for (;;) {
    const next = text.replace(NOISE_TAIL, '');
    if (next === text) break;
    text = next;
  }
  return text.replace(NOISE_WORDS, ' ').replace(/\s+/g, ' ').trim();
}

function guessLanguage(text: string): string {
  if (/[぀-ヿ]/.test(text)) return 'Japanese';
  if (/[가-힯]/.test(text)) return 'Korean';
  if (/[฀-๿]/.test(text)) return 'Thai';
  if (/[一-鿿]/.test(text)) return 'Chinese';
  return 'English';
}

// A first guess at the song's title, singer and language, for the host to correct.
export function draftFromVideo(video: YouTubeVideo): SongDraft {
  const cleaned = cleanTitle(video.title);
  const split = /^(.+?)\s+[-–—]\s+(.+)$/.exec(cleaned);
  const artist = split ? (split[1] ?? '').trim() : '';
  const title = (split ? (split[2] ?? '') : cleaned).trim() || video.title.trim();
  return { title, artist, language: guessLanguage(video.title), genres: [] };
}

export interface KnownTags {
  genres: readonly string[];
  languages: readonly string[];
}

// The song record for a verified video. Optional fields are left out until the host sets them.
// `known` is the spelling to prefer for tags (the library's own, from suggestTags).
export function songFromVideo(
  video: YouTubeVideo,
  draft: SongDraft,
  nowMs: number,
  known: KnownTags = { genres: DEFAULT_GENRES, languages: DEFAULT_LANGUAGES },
  addedBy: Song['addedBy'] = 'host',
): Song {
  const artist = draft.artist.trim();
  const optional: Partial<Pick<Song, 'country' | 'decade' | 'vocal' | 'aliases'>> = {};
  if (draft.country?.trim()) optional.country = draft.country.trim();
  if (draft.decade?.trim()) optional.decade = draft.decade.trim();
  if (draft.vocal) optional.vocal = draft.vocal;
  if (draft.aliases?.length) optional.aliases = draft.aliases;
  return {
    ...optional,
    id: video.id,
    title: draft.title.trim(),
    artist,
    artistKey: normalizeArtist(artist),
    language: canonicalTag(draft.language, known.languages),
    genres: canonicalTags(draft.genres, known.genres),
    durationSec: video.durationSec,
    channel: video.channel,
    addedAt: nowMs,
    addedBy,
    status: 'live',
    refreshedAt: nowMs,
  };
}

// A broken song, re-pointed at a working video of the same song. The host's tags stay; the
// video id and the YouTube facts change, and refreshedAt starts again from now.
export function replacementSong(old: Song, video: YouTubeVideo, nowMs: number): Song {
  return { ...old, id: video.id, durationSec: video.durationSec, channel: video.channel, status: 'live', refreshedAt: nowMs };
}
