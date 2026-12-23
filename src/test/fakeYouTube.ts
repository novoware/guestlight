import type { YouTubeVideo } from '../core/youtubeVideo';
import type { LocalSettings } from '../ports/LocalSettings';
import { YouTubeError, type YouTubeData } from '../ports/YouTubeData';

// A YouTubeData for tests: knows only the videos it is given, and records what was asked.
export interface FakeYouTube extends YouTubeData {
  asked: { videos: string[][]; searches: string[] };
  failWith(error: YouTubeError | null): void;
  setSearchResults(ids: string[]): void;
}

export function createFakeYouTube(known: YouTubeVideo[]): FakeYouTube {
  const asked: FakeYouTube['asked'] = { videos: [], searches: [] };
  let failure: YouTubeError | null = null;
  let searchIds: string[] = known.map((v) => v.id);
  const byId = new Map(known.map((v) => [v.id, v]));
  return {
    asked,
    failWith(error) {
      failure = error;
    },
    setSearchResults(ids) {
      searchIds = ids;
    },
    async videos(ids) {
      asked.videos.push([...ids]);
      if (failure) throw failure;
      return ids.flatMap((id) => byId.get(id) ?? []);
    },
    async search(query) {
      asked.searches.push(query);
      if (failure) throw failure;
      return searchIds.flatMap((id) => byId.get(id) ?? []);
    },
  };
}

export function createMemorySettings(initial: Record<string, string> = {}): LocalSettings & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    async get(name) {
      return values.get(name);
    },
    async set(name, value) {
      values.set(name, value);
    },
    async remove(name) {
      values.delete(name);
    },
  };
}
