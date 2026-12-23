import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DAILY_SEARCHES, parseUsage, recordSearch, searchesLeft, searchesUsed, type SearchUsage } from '../../core/searchQuota';
import { YouTubeError } from '../../ports/YouTubeData';
import { useStudioPorts } from './studioPorts';

export const KEY_NAME = 'youtubeKey';
const USAGE_NAME = 'searchUsage';
// A video that has been on YouTube for years, used to test a new key with one cheap call.
const TEST_VIDEO = 'dQw4w9WgXcQ';

export function describeYouTubeError(error: unknown): string {
  if (error instanceof YouTubeError) return error.message;
  return 'Something went wrong talking to YouTube.';
}

// Studio's YouTube access: the host's key (kept in this browser only) and today's search count.
export function useYouTube() {
  const { settings, youtube, now } = useStudioPorts();
  const [loaded, setLoaded] = useState(false);
  const [key, setKey] = useState<string | undefined>();
  const [usage, setUsage] = useState<SearchUsage | undefined>();
  const usageRef = useRef<SearchUsage | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    Promise.all([settings.get(KEY_NAME), settings.get(USAGE_NAME)]).then(([k, u]) => {
      if (cancelled) return;
      setKey(k || undefined);
      usageRef.current = parseUsage(u);
      setUsage(usageRef.current);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [settings]);

  const data = useMemo(() => (key ? youtube(key) : null), [key, youtube]);

  // Counts one search against today's allowance.
  const countSearch = useCallback(() => {
    usageRef.current = recordSearch(usageRef.current, now());
    setUsage(usageRef.current);
    void settings.set(USAGE_NAME, JSON.stringify(usageRef.current)).catch(() => undefined);
  }, [settings, now]);

  // Tests a key with one call before keeping it. Gives back why not, or null when it was kept.
  const saveKey = useCallback(
    async (typed: string): Promise<string | null> => {
      const candidate = typed.trim();
      if (!candidate) return 'Paste your YouTube API key first.';
      try {
        await youtube(candidate).videos([TEST_VIDEO]);
      } catch (error) {
        // A used-up allowance still proves the key is real.
        if (!(error instanceof YouTubeError && error.code === 'quota')) return describeYouTubeError(error);
      }
      try {
        await settings.set(KEY_NAME, candidate);
      } catch {
        return 'This browser would not save the key. Private browsing can cause this.';
      }
      setKey(candidate);
      return null;
    },
    [settings, youtube],
  );

  const removeKey = useCallback(async () => {
    await settings.remove(KEY_NAME).catch(() => undefined);
    setKey(undefined);
  }, [settings]);

  return {
    loaded,
    hasKey: key !== undefined,
    data,
    searchesUsed: searchesUsed(usage, now()),
    searchesLeft: searchesLeft(usage, now()),
    dailySearches: DAILY_SEARCHES,
    countSearch,
    saveKey,
    removeKey,
  };
}
