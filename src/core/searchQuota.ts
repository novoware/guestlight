// Studio's count of YouTube searches used today. YouTube allows 100 search.list calls a day per
// project and resets at midnight Pacific time. This count is a guide for the host: YouTube's own
// "quota exceeded" answer is what really stops a search. Time is passed in, never read.

export const DAILY_SEARCHES = 100;

export interface SearchUsage {
  day: number; // quotaDay() of the searches counted in `used`
  used: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Midnight Pacific is 08:00 UTC in winter and 07:00 UTC in summer; the winter offset is used
// all year, so around a daylight-saving change the count can be an hour off. That is harmless.
export function quotaDay(nowMs: number): number {
  return Math.floor((nowMs - 8 * HOUR) / DAY);
}

export function searchesUsed(usage: SearchUsage | undefined, nowMs: number): number {
  return usage && usage.day === quotaDay(nowMs) ? usage.used : 0;
}

export function searchesLeft(usage: SearchUsage | undefined, nowMs: number): number {
  return Math.max(0, DAILY_SEARCHES - searchesUsed(usage, nowMs));
}

export function recordSearch(usage: SearchUsage | undefined, nowMs: number): SearchUsage {
  return { day: quotaDay(nowMs), used: searchesUsed(usage, nowMs) + 1 };
}

// Reads what was stored; anything damaged counts as "nothing recorded".
export function parseUsage(text: string | undefined): SearchUsage | undefined {
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null) return undefined;
    const { day, used } = value as Record<string, unknown>;
    if (typeof day !== 'number' || typeof used !== 'number' || !Number.isInteger(used) || used < 0) return undefined;
    return { day, used };
  } catch {
    return undefined;
  }
}
