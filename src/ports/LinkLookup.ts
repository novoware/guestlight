// Checks a pasted YouTube link without an API key: does the video exist, can it be embedded,
// and what is it called. Used on guests' phones. It cannot say how long the video is or whether
// it is age-restricted; Stage finds that out when the video plays and skips what does not fit.

import type { LinkLookupResult } from '../core/linkSongs';

export interface LinkLookup {
  lookup(videoId: string): Promise<LinkLookupResult>;
}
