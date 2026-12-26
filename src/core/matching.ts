// Which of YouTube's videos is the karaoke version of a suggested song. The AI may choose among
// the playable candidates; without a usable answer from it, the score here decides, and a video
// that does not clearly match is left out rather than guessed at.

import { normalizeArtist, normalizeTitle, plainText } from './library';
import { looksLikeKaraoke, videoProblem, type YouTubeVideo } from './youtubeVideo';

export interface Wanted {
  title: string;
  artist: string;
  durationSec?: number;
  titleAliases?: string[];
  artistAliases?: string[];
}

// Scripts written without spaces between words, where "whole word" means nothing.
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/;

function contains(haystack: string, needle: string): boolean {
  if (!needle) return false;
  return UNSPACED.test(needle) ? haystack.includes(needle) : ` ${haystack} `.includes(` ${needle} `);
}

// Lyric videos usually keep the original singer's voice, so they rank below true karaoke.
const LYRICS_ONLY = /lyrics|sing ?along/i;
const NO_VOCALS = /karaoke|\bktv\b|instrumental|backing track|minus one|卡拉|伴奏|伴唱|カラオケ|オフボーカル|가라오케|노래방|반주/i;

// Karaoke made from the original music video, or released officially, which singers like better
// than stock footage.
const ORIGINAL_VIDEO = /\b(?:MV|MTV)\b|MV版|原版(?:影像|畫面|画面)|本人映像|\bofficial\b|官方/i;

// Higher is better. null: not clearly the karaoke version of this song.
export function matchScore(wanted: Wanted, video: YouTubeVideo): number | null {
  const title = plainText(video.title);
  const titles = [wanted.title, ...(wanted.titleAliases ?? [])];
  if (!titles.some((t) => contains(title, normalizeTitle(t)))) return null;
  const words = `${video.title} ${video.channel}`;
  if (!looksLikeKaraoke(words)) return null;

  const channel = plainText(video.channel);
  const artists = [wanted.artist, ...(wanted.artistAliases ?? [])].map(normalizeArtist);
  let score = 0;
  if (artists.some((a) => contains(title, a) || contains(channel, a))) score += 100;
  if (NO_VOCALS.test(words)) score += ORIGINAL_VIDEO.test(video.title) ? 80 : 50;
  else if (LYRICS_ONLY.test(words)) score += 10;
  if (wanted.durationSec) score += Math.max(0, 40 - Math.abs(video.durationSec - wanted.durationSec) / 3);
  return score;
}

// The videos that can be played at all, best match first. Ones that do not match stay at the end:
// the AI can still recognise a title written in another script.
export function usableCandidates(wanted: Wanted, videos: readonly YouTubeVideo[]): YouTubeVideo[] {
  return videos
    .filter((v) => videoProblem(v) === null)
    .map((v) => ({ v, score: matchScore(wanted, v) ?? -1 }))
    .sort((a, b) => b.score - a.score)
    .map((s) => s.v);
}

// pick: the AI's position in `candidates`, null when it says none fits, undefined when it did not
// answer.
export function chooseVideo(
  wanted: Wanted,
  candidates: readonly YouTubeVideo[],
  pick: number | null | undefined,
): YouTubeVideo | undefined {
  if (pick === null) return undefined;
  const picked = pick === undefined || !Number.isInteger(pick) ? undefined : candidates[pick];
  return picked ?? candidates.find((v) => matchScore(wanted, v) !== null);
}
