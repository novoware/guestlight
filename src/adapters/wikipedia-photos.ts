// SingerPhotos over Wikipedia's public API (no key). Sends only the singer's name. origin=* is
// what lets a browser call it.

import type { PhotoPage } from '../core/singerPhoto';
import type { SingerPhotos } from '../ports/SingerPhotos';

interface ApiPage {
  index?: number;
  title?: string;
  description?: string;
  fullurl?: string;
  thumbnail?: { source?: string };
  pageprops?: { disambiguation?: string };
}

// Wikipedia turns away bursts of requests, so they are spaced out, and a "too many" answer is
// waited out.
const GAP_MS = 300;
const TRIES = 4;
const MAX_WAIT_MS = 30_000;

export function createWikipediaPhotos(
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
  sleep: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): SingerPhotos {
  async function get(url: string): Promise<Response> {
    for (let attempt = 1; ; attempt += 1) {
      await sleep(GAP_MS);
      const response = await fetchFn(url);
      if (response.status !== 429 || attempt === TRIES) return response;
      const asked = Number(response.headers.get('Retry-After')) * 1000;
      await sleep(Math.min(asked || attempt * 2000, MAX_WAIT_MS));
    }
  }

  return {
    async search(wiki, query) {
      const params = new URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        origin: '*',
        generator: 'search',
        gsrsearch: query,
        gsrlimit: '5',
        redirects: '1',
        prop: 'pageimages|description|info|pageprops',
        piprop: 'thumbnail',
        pithumbsize: '330',
        inprop: 'url',
        ppprop: 'disambiguation',
      });
      const response = await get(`https://${wiki}.wikipedia.org/w/api.php?${params}`);
      if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
      const body = (await response.json()) as { query?: { pages?: ApiPage[] } };
      return [...(body.query?.pages ?? [])]
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        .flatMap((p): PhotoPage[] => {
          if (!p.title || !p.fullurl) return [];
          const image = p.thumbnail?.source;
          return [{
            title: p.title,
            description: p.description ?? '',
            pageUrl: p.fullurl,
            ...(image ? { imageUrl: image } : {}),
            disambiguation: p.pageprops?.disambiguation !== undefined,
          }];
        });
    },
  };
}
