// The curator's review inbox: each suggestion, the videos YouTube offered for it, and what the
// host decided. Kept in this browser, so a run that stops half way costs no searches twice.
// Each function gives back a new inbox.

import type { Suggestion } from './curator';
import { STALE_AFTER_DAYS } from './library';
import { chooseVideo } from './matching';
import type { YouTubeVideo } from './youtubeVideo';

export type InboxStatus = 'waiting' | 'found' | 'not-found' | 'added' | 'rejected';

export interface InboxItem {
  key: string;
  suggestion: Suggestion;
  status: InboxStatus;
  candidates: YouTubeVideo[];
  videoId?: string; // always one of the candidates
  foundAt?: number; // when YouTube described the candidates: the song's refreshedAt
}

export function addToInbox(inbox: readonly InboxItem[], suggestions: readonly Suggestion[], newKey: () => string): InboxItem[] {
  return [...inbox, ...suggestions.map((suggestion) => ({ key: newKey(), suggestion, status: 'waiting' as const, candidates: [] }))];
}

const change = (inbox: readonly InboxItem[], key: string, edit: (item: InboxItem) => InboxItem) =>
  inbox.map((item) => (item.key === key ? edit(item) : item));

export const toSearch = (inbox: readonly InboxItem[]) => inbox.filter((i) => i.status === 'waiting');

export function foundInInbox(
  inbox: readonly InboxItem[],
  key: string,
  candidates: readonly YouTubeVideo[],
  videoId: string | undefined,
  nowMs: number,
): InboxItem[] {
  return change(inbox, key, ({ videoId: _old, ...item }) => {
    const next: InboxItem = { ...item, candidates: [...candidates], status: 'not-found', foundAt: nowMs };
    return videoId && candidates.some((v) => v.id === videoId) ? { ...next, status: 'found', videoId } : next;
  });
}

// The AI's choice among a song's candidates, arriving after the score's own choice was recorded.
// It never undoes what the host has since decided.
export function pickInInbox(inbox: readonly InboxItem[], key: string, pick: number | null | undefined): InboxItem[] {
  return change(inbox, key, (item) => {
    if (pick === undefined || (item.status !== 'found' && item.status !== 'not-found')) return item;
    const { videoId: _old, ...rest } = item;
    const video = chooseVideo(item.suggestion, item.candidates, pick);
    return video ? { ...rest, status: 'found', videoId: video.id } : { ...rest, status: 'not-found' };
  });
}

// Songs that came with their videos already (a singer search).
export function addFoundToInbox(
  inbox: readonly InboxItem[],
  found: readonly { suggestion: Suggestion; candidates: YouTubeVideo[] }[],
  newKey: () => string,
  nowMs: number,
): InboxItem[] {
  return [
    ...inbox,
    ...found.map(({ suggestion, candidates }) => ({
      key: newKey(), suggestion, candidates, status: 'found' as const, videoId: candidates[0]!.id, foundAt: nowMs,
    })),
  ];
}

// YouTube's facts may be kept for 30 days: older ones are forgotten and searched for again.
export function dropStale(inbox: readonly InboxItem[], nowMs: number): InboxItem[] {
  return inbox.map((item) => {
    if (item.foundAt === undefined || nowMs - item.foundAt <= STALE_AFTER_DAYS * 86_400_000) return item;
    const { videoId: _v, foundAt: _f, ...rest } = item;
    const done = item.status === 'added' || item.status === 'rejected';
    return { ...rest, candidates: [], status: done ? item.status : 'waiting' };
  });
}

export function chooseInInbox(inbox: readonly InboxItem[], key: string, videoId: string): InboxItem[] {
  return change(inbox, key, (item) =>
    item.candidates.some((v) => v.id === videoId) ? { ...item, status: 'found', videoId } : item,
  );
}

export function editInInbox(inbox: readonly InboxItem[], key: string, edit: Partial<Suggestion>): InboxItem[] {
  return change(inbox, key, (item) => ({ ...item, suggestion: { ...item.suggestion, ...edit } }));
}

export function markInInbox(inbox: readonly InboxItem[], key: string, status: InboxStatus): InboxItem[] {
  return change(inbox, key, (item) => ({ ...item, status }));
}

export const removeFinished = (inbox: readonly InboxItem[]) =>
  inbox.filter((i) => i.status !== 'added' && i.status !== 'rejected');

const STATUSES: readonly string[] = ['waiting', 'found', 'not-found', 'added', 'rejected'];

function isItem(value: unknown): value is InboxItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Partial<InboxItem>;
  return (
    typeof item.key === 'string' &&
    typeof item.suggestion?.title === 'string' &&
    typeof item.suggestion.artist === 'string' &&
    Array.isArray(item.suggestion.genres) &&
    Array.isArray(item.candidates) &&
    STATUSES.includes(item.status ?? '')
  );
}

export function parseInbox(stored: string | undefined): InboxItem[] {
  if (!stored) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value) ? value.filter(isItem) : [];
  } catch {
    return [];
  }
}
