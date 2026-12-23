// Songs a guest adds by pasting a YouTube link: the host's settings for them, what to keep of
// the title and channel, what YouTube's oEmbed answer means, and the "Guest picks" that sung
// link songs leave for the host. Only reads what it is given; asking YouTube is the LinkLookup
// port's job.

import type { RoomSettings } from './model';

export const DEFAULT_MAX_LINK_SEC = 600;
export const MAX_TITLE_LENGTH = 150;
export const MAX_CHANNEL_LENGTH = 100;

// Older rooms have no link settings, so the defaults apply: links on, up to 10 minutes.
export const linksAllowed = (settings: Pick<RoomSettings, 'allowLinks'>): boolean => settings.allowLinks !== false;
export const maxLinkSec = (settings: Pick<RoomSettings, 'maxLinkSec'>): number => settings.maxLinkSec ?? DEFAULT_MAX_LINK_SEC;

const cut = (text: string, max: number): string => [...text.trim()].slice(0, max).join('');

export interface LinkMeta {
  title: string;
  channel: string;
  durationSec?: number;
}

// What is stored with a link song in the queue: trimmed and cut to size (the room document is
// shared by every phone, so a guest cannot be allowed to put a megabyte in it). Null when there
// is no usable title.
export function cleanLinkMeta(meta: Partial<LinkMeta> | undefined): LinkMeta | null {
  const title = cut(meta?.title ?? '', MAX_TITLE_LENGTH);
  if (!title) return null;
  const clean: LinkMeta = { title, channel: cut(meta?.channel ?? '', MAX_CHANNEL_LENGTH) };
  const length = meta?.durationSec;
  if (typeof length === 'number' && Number.isFinite(length) && length > 0) clean.durationSec = Math.round(length);
  return clean;
}

export type LinkLookupFailure =
  | 'not-found' // no such video, or it is private
  | 'not-embeddable' // the owner does not allow it to play outside YouTube
  | 'unavailable'; // YouTube could not be reached or gave an odd answer

export type LinkLookupResult = { ok: true; title: string; channel: string } | { ok: false; reason: LinkLookupFailure };

// Reads YouTube's oEmbed answer: 200 with the title and channel, 401 when embedding is blocked,
// 400 or 404 for a video that does not exist or is private.
export function classifyOEmbed(status: number, body: unknown): LinkLookupResult {
  if (status === 401) return { ok: false, reason: 'not-embeddable' };
  if (status === 400 || status === 404) return { ok: false, reason: 'not-found' };
  if (status !== 200) return { ok: false, reason: 'unavailable' };
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const title = typeof record['title'] === 'string' ? record['title'].trim() : '';
  if (!title) return { ok: false, reason: 'not-found' };
  return { ok: true, title, channel: typeof record['author_name'] === 'string' ? record['author_name'] : '' };
}

// Stage learns a link song's real length only once it plays. 0 or NaN means "not known".
export function linkTooLong(settings: Pick<RoomSettings, 'maxLinkSec'>, durationSec: number): boolean {
  return Number.isFinite(durationSec) && durationSec > 0 && durationSec > maxLinkSec(settings);
}

// A song a guest brought by link and the room sang to the end: the host may want to keep it.
export interface GuestPick {
  id: string; // the YouTube video id
  title: string;
  channel: string;
  durationSec?: number;
  sungAt: number; // the last time it was sung
  times: number; // how many times it has been sung
}

export function makePick(
  item: { songId: string; meta?: { title: string; channel: string } },
  durationSec: number,
  nowMs: number,
): GuestPick | null {
  if (!item.meta) return null;
  const pick: GuestPick = { id: item.songId, title: item.meta.title, channel: item.meta.channel, sungAt: nowMs, times: 1 };
  if (Number.isFinite(durationSec) && durationSec > 0) pick.durationSec = Math.round(durationSec);
  return pick;
}

// The same song sung again: one pick with a higher count.
export function mergePick(existing: GuestPick, again: GuestPick): GuestPick {
  return { ...existing, sungAt: Math.max(existing.sungAt, again.sungAt), times: existing.times + again.times };
}

// What to tell a guest whose link could not be used.
export function describeLookupFailure(reason: LinkLookupFailure): string {
  switch (reason) {
    case 'not-found':
      return 'YouTube cannot find that video. It may be private or removed.';
    case 'not-embeddable':
      return 'The owner of that video does not allow it to play outside YouTube, so it cannot be added.';
    case 'unavailable':
      return 'Could not reach YouTube. Check your connection and try again.';
  }
}
