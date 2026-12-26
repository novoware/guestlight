// Looks up pages that may show a singer. Only Studio uses it, and only public singer names are
// sent. core/singerPhoto.ts decides which pages are worth offering the host.

import type { PhotoPage, Wiki } from '../core/singerPhoto';

export interface SingerPhotos {
  // Pages matching a search on one Wikipedia, best search result first. Throws when it cannot
  // be reached.
  search(wiki: Wiki, query: string): Promise<PhotoPage[]>;
}
