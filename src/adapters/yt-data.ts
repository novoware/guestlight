// YouTubeData over the YouTube Data API v3. Studio only: this file must never reach Stage or
// Remote. The key is added to each request and never logged or put in an error message.

import { parseIsoDuration, type YouTubeVideo } from '../core/youtubeVideo';
import { YouTubeError, type YouTubeData } from '../ports/YouTubeData';

const BASE = 'https://www.googleapis.com/youtube/v3';
const BATCH = 50; // videos.list takes up to 50 ids

interface ApiVideo {
  id?: string;
  snippet?: { title?: string; channelTitle?: string; liveBroadcastContent?: string };
  contentDetails?: { duration?: string; contentRating?: { ytRating?: string } };
  status?: { embeddable?: boolean; privacyStatus?: string };
}

interface ApiError {
  error?: { code?: number; message?: string; errors?: { reason?: string }[] };
}

function toVideo(item: ApiVideo): YouTubeVideo | null {
  if (!item.id) return null;
  return {
    id: item.id,
    title: item.snippet?.title ?? '',
    channel: item.snippet?.channelTitle ?? '',
    durationSec: parseIsoDuration(item.contentDetails?.duration) ?? 0,
    embeddable: item.status?.embeddable === true,
    ageRestricted: item.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted',
    isPublic: item.status?.privacyStatus === 'public',
    isLive: (item.snippet?.liveBroadcastContent ?? 'none') !== 'none',
  };
}

function failure(status: number, body: ApiError): YouTubeError {
  const reasons = (body.error?.errors ?? []).map((e) => e.reason ?? '');
  const has = (...names: string[]) => reasons.some((r) => names.includes(r));
  if (has('quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded')) {
    return new YouTubeError('quota', 'YouTube says today\'s allowance for this key is used up. It resets at midnight Pacific time.');
  }
  if (has('keyInvalid', 'keyExpired') || /API key not valid|API key expired/i.test(body.error?.message ?? '')) {
    return new YouTubeError('bad-key', 'YouTube does not accept this key. Check that it was copied whole.');
  }
  if (has('accessNotConfigured', 'serviceDisabled') || /has not been used|is disabled/i.test(body.error?.message ?? '')) {
    return new YouTubeError('not-enabled', 'The YouTube Data API is not turned on for this key\'s project.');
  }
  if (status === 403 || has('forbidden', 'ipRefererBlocked') || /referer/i.test(body.error?.message ?? '')) {
    return new YouTubeError('bad-key', 'YouTube refused this key here. If it is restricted to certain sites, this site must be on its list.');
  }
  return new YouTubeError('other', `YouTube answered with an error (${status}).`);
}

export function createYouTubeData(apiKey: string, fetchFn: typeof fetch = (...args) => fetch(...args)): YouTubeData {
  async function get(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(`${BASE}/${path}`);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set('key', apiKey);
    let response: Response;
    try {
      response = await fetchFn(url.toString());
    } catch {
      throw new YouTubeError('network', 'Could not reach YouTube. Check your connection.');
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = {};
    }
    if (!response.ok) throw failure(response.status, body as ApiError);
    return body;
  }

  async function videos(ids: readonly string[]): Promise<YouTubeVideo[]> {
    const unique = ids.filter((id, i) => ids.indexOf(id) === i);
    const found = new Map<string, YouTubeVideo>();
    for (let i = 0; i < unique.length; i += BATCH) {
      const body = (await get('videos', {
        part: 'snippet,contentDetails,status',
        id: unique.slice(i, i + BATCH).join(','),
        maxResults: String(BATCH),
      })) as { items?: ApiVideo[] };
      for (const item of body.items ?? []) {
        const video = toVideo(item);
        if (video) found.set(video.id, video);
      }
    }
    return unique.flatMap((id) => found.get(id) ?? []);
  }

  async function search(query: string, maxResults = 8): Promise<YouTubeVideo[]> {
    const body = (await get('search', {
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      maxResults: String(Math.min(Math.max(maxResults, 1), 50)),
      q: query,
    })) as { items?: { id?: { videoId?: string } }[] };
    const ids = (body.items ?? []).flatMap((item) => (item.id?.videoId ? [item.id.videoId] : []));
    return ids.length ? videos(ids) : [];
  }

  return { videos, search };
}
