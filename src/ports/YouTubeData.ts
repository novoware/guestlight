// What Studio asks YouTube's Data API. Only Studio uses it: guests never search, and during a
// party the app makes no Data API calls except a guest's pasted link (a later phase).

import type { YouTubeVideo } from '../core/youtubeVideo';

export type YouTubeErrorCode =
  | 'bad-key' // the key is missing, wrong, or restricted from this site
  | 'not-enabled' // the key's project has not turned on the YouTube Data API
  | 'quota' // today's allowance is used up
  | 'network' // no connection
  | 'other';

export class YouTubeError extends Error {
  constructor(
    readonly code: YouTubeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'YouTubeError';
  }
}

export interface YouTubeData {
  // The facts for each id (videos.list, 1 quota unit per 50). Ids YouTube does not know are left out.
  videos(ids: readonly string[]): Promise<YouTubeVideo[]>;
  // Videos matching a text search (search.list, one of 100 a day). Every result is looked up again
  // with videos.list, so the facts come from YouTube's own record of each video.
  search(query: string, maxResults?: number): Promise<YouTubeVideo[]>;
}
