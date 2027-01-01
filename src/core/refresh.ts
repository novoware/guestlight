// Stored YouTube data has to be refreshed or deleted within 30 days. Studio looks the videos up
// again with videos.list; this says which songs are due and what the answer changes.

import { linked, type LibraryData } from './libraryEdit';
import type { Song } from './model';
import type { YouTubeVideo } from './youtubeVideo';

// Earlier than the 30-day limit, so the host is asked while there is still time.
export const REFRESH_AFTER_DAYS = 25;

export function dueForRefresh(songs: readonly Song[], nowMs: number): Song[] {
  return songs.filter((s) => nowMs - s.refreshedAt > REFRESH_AFTER_DAYS * 86_400_000);
}

// A video that no longer plays here. A long or live one was the host's to accept.
const unplayable = (video: YouTubeVideo) => !video.embeddable || video.ageRestricted || !video.isPublic;

// `asked` are the ids that were looked up; `videos` is what YouTube still knows of them. The
// host's title, singers and tags are left alone. `broke` are the songs that stopped working.
export function refreshSongs(
  library: LibraryData,
  asked: readonly string[],
  videos: readonly YouTubeVideo[],
  nowMs: number,
): { library: LibraryData; broke: Song[] } {
  const wanted = new Set(asked);
  const found = new Map(videos.map((v) => [v.id, v]));
  const broke: Song[] = [];
  const songs = library.songs.map((song): Song => {
    if (!wanted.has(song.id)) return song;
    const video = found.get(song.id);
    const broken = !video || unplayable(video);
    if (broken && song.status === 'live') broke.push(song);
    return {
      ...song,
      // Nothing is left to refresh the channel name from, so it is deleted.
      channel: video ? video.channel : '',
      // The length stays when there is none to replace it: a library file needs one.
      durationSec: video?.durationSec || song.durationSec,
      status: broken ? 'broken' : song.status,
      refreshedAt: nowMs,
    };
  });
  return { library: linked({ ...library, songs }), broke };
}
