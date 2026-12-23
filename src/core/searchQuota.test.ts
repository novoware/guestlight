import { describe, expect, it } from 'vitest';
import { DAILY_SEARCHES, parseUsage, quotaDay, recordSearch, searchesLeft, searchesUsed } from './searchQuota';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 2026-01-10 12:00 UTC is 04:00 on the 10th in Pacific time.
const NOON = Date.UTC(2026, 0, 10, 12);

describe('search quota', () => {
  it('allows 100 searches a day', () => expect(DAILY_SEARCHES).toBe(100));

  it('starts a new quota day at midnight Pacific, not midnight UTC', () => {
    expect(quotaDay(Date.UTC(2026, 0, 10, 7, 59))).toBe(quotaDay(Date.UTC(2026, 0, 10, 0, 0)));
    expect(quotaDay(Date.UTC(2026, 0, 10, 8, 0))).toBe(quotaDay(Date.UTC(2026, 0, 10, 7, 59)) + 1);
  });

  it('counts nothing used when nothing is recorded', () => {
    expect(searchesUsed(undefined, NOON)).toBe(0);
    expect(searchesLeft(undefined, NOON)).toBe(100);
  });

  it('counts each search', () => {
    let usage = recordSearch(undefined, NOON);
    usage = recordSearch(usage, NOON);
    expect(searchesUsed(usage, NOON)).toBe(2);
    expect(searchesLeft(usage, NOON)).toBe(98);
  });

  it('forgets yesterday', () => {
    const usage = recordSearch(recordSearch(undefined, NOON), NOON);
    expect(searchesUsed(usage, NOON + DAY)).toBe(0);
    expect(recordSearch(usage, NOON + DAY)).toEqual({ day: quotaDay(NOON + DAY), used: 1 });
  });

  it('never goes below zero left', () => {
    expect(searchesLeft({ day: quotaDay(NOON), used: 250 }, NOON)).toBe(0);
  });

  it('reads stored usage and ignores damaged text', () => {
    expect(parseUsage(JSON.stringify({ day: 5, used: 3 }))).toEqual({ day: 5, used: 3 });
    expect(parseUsage('nonsense')).toBeUndefined();
    expect(parseUsage(undefined)).toBeUndefined();
    expect(parseUsage('{"day":"x","used":1}')).toBeUndefined();
    expect(parseUsage('{"day":5,"used":-1}')).toBeUndefined();
  });
});
