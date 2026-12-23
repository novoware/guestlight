// LinkLookup over YouTube's oEmbed address. It needs no API key and no quota, and YouTube allows
// browsers on other sites to call it. A video the owner blocked from embedding gets a 401, and
// one that does not exist or is private gets a 400 or 404.

import { classifyOEmbed } from '../core/linkSongs';
import type { LinkLookup } from '../ports/LinkLookup';

export function createOEmbedLookup(fetchFn: typeof fetch = (...args) => fetch(...args)): LinkLookup {
  return {
    async lookup(videoId) {
      const watch = `https://www.youtube.com/watch?v=${videoId}`;
      const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`;
      try {
        const response = await fetchFn(url);
        const body: unknown = await response.json().catch(() => null);
        return classifyOEmbed(response.status, body);
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
  };
}
