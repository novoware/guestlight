import type { PhotoPage, Wiki } from '../core/singerPhoto';
import type { SingerPhotos } from '../ports/SingerPhotos';

// SingerPhotos for tests: answers by search words, and records what was asked.
export function createFakePhotos(pages: Record<string, PhotoPage[]> = {}) {
  const asked: { wiki: Wiki; query: string }[] = [];
  let failing = false;
  const photos: SingerPhotos = {
    async search(wiki, query) {
      asked.push({ wiki, query });
      if (failing) throw new Error('offline');
      return pages[query] ?? [];
    },
  };
  return { photos, asked, fail: (value = true) => (failing = value) };
}
