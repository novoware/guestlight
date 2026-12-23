import { describe, expect, it } from 'vitest';
import {
  classifyOEmbed,
  cleanLinkMeta,
  describeLookupFailure,
  DEFAULT_MAX_LINK_SEC,
  linksAllowed,
  linkTooLong,
  makePick,
  maxLinkSec,
  mergePick,
  MAX_CHANNEL_LENGTH,
  MAX_TITLE_LENGTH,
} from './linkSongs';

describe('host settings for links', () => {
  it('allows links, up to 10 minutes, when the host has not said otherwise (older rooms too)', () => {
    expect(linksAllowed({})).toBe(true);
    expect(maxLinkSec({})).toBe(DEFAULT_MAX_LINK_SEC);
    expect(DEFAULT_MAX_LINK_SEC).toBe(600);
  });
  it('follows what the host chose', () => {
    expect(linksAllowed({ allowLinks: false })).toBe(false);
    expect(maxLinkSec({ maxLinkSec: 300 })).toBe(300);
  });
});

describe('cleanLinkMeta', () => {
  it('trims the title and channel', () => {
    expect(cleanLinkMeta({ title: '  Song  ', channel: ' Chan ' })).toEqual({ title: 'Song', channel: 'Chan' });
  });
  it('cuts overlong text instead of refusing the song', () => {
    const meta = cleanLinkMeta({ title: 'x'.repeat(500), channel: 'y'.repeat(500) })!;
    expect([...meta.title]).toHaveLength(MAX_TITLE_LENGTH);
    expect([...meta.channel]).toHaveLength(MAX_CHANNEL_LENGTH);
  });
  it('does not cut an emoji in half', () => {
    const meta = cleanLinkMeta({ title: '🎤'.repeat(MAX_TITLE_LENGTH + 5), channel: 'c' })!;
    expect(meta.title).toBe('🎤'.repeat(MAX_TITLE_LENGTH));
  });
  it('refuses a missing or blank title', () => {
    expect(cleanLinkMeta(undefined)).toBeNull();
    expect(cleanLinkMeta({ title: '   ', channel: 'c' })).toBeNull();
  });
  it('allows a missing channel and keeps a length only when it is a sensible number', () => {
    expect(cleanLinkMeta({ title: 'T', channel: '' })).toEqual({ title: 'T', channel: '' });
    expect(cleanLinkMeta({ title: 'T', channel: 'c', durationSec: 200 })).toEqual({ title: 'T', channel: 'c', durationSec: 200 });
    expect(cleanLinkMeta({ title: 'T', channel: 'c', durationSec: -5 })).toEqual({ title: 'T', channel: 'c' });
    expect(cleanLinkMeta({ title: 'T', channel: 'c', durationSec: Number.NaN })).toEqual({ title: 'T', channel: 'c' });
  });
});

describe('classifyOEmbed', () => {
  it('reads the title and channel from a good answer', () => {
    expect(classifyOEmbed(200, { title: 'Song', author_name: 'Chan' })).toEqual({ ok: true, title: 'Song', channel: 'Chan' });
  });
  it('treats an answer with no title as unusable', () => {
    expect(classifyOEmbed(200, {})).toEqual({ ok: false, reason: 'not-found' });
    expect(classifyOEmbed(200, null)).toEqual({ ok: false, reason: 'not-found' });
  });
  it('says a video that does not exist, or is private, was not found', () => {
    expect(classifyOEmbed(400, null)).toEqual({ ok: false, reason: 'not-found' });
    expect(classifyOEmbed(404, null)).toEqual({ ok: false, reason: 'not-found' });
  });
  it('says a video whose owner blocks embedding cannot be embedded', () => {
    expect(classifyOEmbed(401, null)).toEqual({ ok: false, reason: 'not-embeddable' });
  });
  it('reports anything else as a problem reaching YouTube', () => {
    expect(classifyOEmbed(500, null)).toEqual({ ok: false, reason: 'unavailable' });
    expect(classifyOEmbed(429, null)).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('linkTooLong', () => {
  const room = { settings: { maxLinkSec: 300 } };
  it('is true past the host\'s limit and false at it', () => {
    expect(linkTooLong(room.settings, 301)).toBe(true);
    expect(linkTooLong(room.settings, 300)).toBe(false);
  });
  it('uses 10 minutes when the host set nothing', () => {
    expect(linkTooLong({}, 601)).toBe(true);
    expect(linkTooLong({}, 600)).toBe(false);
  });
  it('does not act on a length that is not known', () => {
    expect(linkTooLong({}, 0)).toBe(false);
    expect(linkTooLong({}, Number.NaN)).toBe(false);
  });
});

describe('guest picks', () => {
  const item = { songId: 'abcdefghijk', meta: { title: 'Song', channel: 'Chan' } };
  it('makes a pick from a link song that was sung to the end', () => {
    expect(makePick(item, 213, 5_000)).toEqual({ id: 'abcdefghijk', title: 'Song', channel: 'Chan', durationSec: 213, sungAt: 5_000, times: 1 });
  });
  it('leaves the length out when the player did not know it', () => {
    expect(makePick(item, 0, 5_000)).toEqual({ id: 'abcdefghijk', title: 'Song', channel: 'Chan', sungAt: 5_000, times: 1 });
  });
  it('gives nothing for a song with no details', () => {
    expect(makePick({ songId: 'abcdefghijk' }, 200, 0)).toBeNull();
  });
  it('counts a song sung again, and keeps the latest time', () => {
    const first = makePick(item, 213, 1_000)!;
    expect(mergePick(first, makePick(item, 213, 9_000)!)).toMatchObject({ times: 2, sungAt: 9_000, title: 'Song' });
  });
});

describe('describeLookupFailure', () => {
  it('has a plain sentence for each reason', () => {
    for (const reason of ['not-found', 'not-embeddable', 'unavailable'] as const) {
      expect(describeLookupFailure(reason).length).toBeGreaterThan(20);
    }
  });
});
