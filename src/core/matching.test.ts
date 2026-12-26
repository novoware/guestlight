import { describe, expect, it } from 'vitest';
import { chooseVideo, matchScore, usableCandidates } from './matching';
import type { YouTubeVideo } from './youtubeVideo';

const video = (over: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
  id: 'aaaaaaaaaaa', title: 'Queen - Somebody To Love (Karaoke Version)', channel: 'Sing King', durationSec: 300,
  embeddable: true, ageRestricted: false, isPublic: true, isLive: false, ...over,
});
const wanted = { title: 'Somebody To Love', artist: 'Queen', durationSec: 296 };

describe('matchScore', () => {
  it('rejects a video whose title is a different song', () => {
    expect(matchScore(wanted, video({ title: 'Queen - Flash (Karaoke)' }))).toBeNull();
  });
  it('matches whole words only', () => {
    expect(matchScore({ title: 'Go', artist: 'x' }, video({ title: 'Gold (Karaoke)' }))).toBeNull();
  });
  it('reads the whole video title, even past "ft."', () => {
    expect(matchScore({ title: 'Flash', artist: 'Queen' }, video({ title: 'Queen ft. Bowie - Flash (Karaoke)' }))).not.toBeNull();
  });
  it('matches Chinese titles written without spaces', () => {
    expect(matchScore({ title: '十年', artist: '陳奕迅' }, video({ title: '陳奕迅十年KTV伴奏' }))).not.toBeNull();
  });
  it('rejects a video that is not karaoke by its title or channel', () => {
    expect(matchScore(wanted, video({ title: 'Queen - Somebody To Love (Official Video)', channel: 'Queen Official' }))).toBeNull();
    expect(matchScore(wanted, video({ title: 'Queen - Somebody To Love', channel: 'Sing King Karaoke' }))).not.toBeNull();
  });
  it('prefers the right singer, then karaoke over lyrics, then the closer length', () => {
    const score = (over: Partial<YouTubeVideo>) => matchScore(wanted, video(over))!;
    expect(score({})).toBeGreaterThan(score({ title: 'Somebody To Love (Karaoke Version)' }));
    expect(score({})).toBeGreaterThan(score({ title: 'Queen - Somebody To Love (Lyrics)', channel: 'c' }));
    expect(score({ durationSec: 298 })).toBeGreaterThan(score({ durationSec: 500 }));
  });
  it.each(['原版MV', '官方 MV', 'Original MTV', 'MV版', '原版畫面', '本人映像', 'Official', '官方'])('adds points to karaoke with the original video (%s)', (words) => {
    const score = (title: string) => matchScore(wanted, video({ title }))!;
    expect(score(`Queen - Somebody To Love ${words} KTV`)).toBeGreaterThan(score('Queen - Somebody To Love KTV'));
  });
  it('keeps the right singer ahead of an original video', () => {
    const score = (title: string) => matchScore(wanted, video({ title }))!;
    expect(score('Queen - Somebody To Love (Karaoke)')).toBeGreaterThan(score('Somebody To Love (Karaoke) Original MV'));
  });
  it('gives no such points to a music video that is not karaoke', () => {
    expect(matchScore(wanted, video({ title: 'Queen - Somebody To Love (Official MV)', channel: 'Queen' }))).toBeNull();
    const score = (title: string) => matchScore(wanted, video({ title, channel: 'c' }))!;
    expect(score('Queen - Somebody To Love Official MV Lyrics')).toBe(score('Queen - Somebody To Love Lyrics'));
  });
});

describe('usableCandidates', () => {
  it('drops videos that cannot be played and puts the best match first', () => {
    const list = [
      video({ id: 'b', title: 'Something else' }),
      video({ id: 'c', embeddable: false }),
      video({ id: 'd', durationSec: 900 }),
      video({ id: 'e' }),
    ];
    expect(usableCandidates(wanted, list).map((v) => v.id)).toEqual(['e', 'b']);
  });
});

describe('chooseVideo', () => {
  const candidates = [video({ id: 'best' }), video({ id: 'other', title: 'whatever' })];

  it('takes the AI pick by position', () => expect(chooseVideo(wanted, candidates, 1)?.id).toBe('other'));
  it('takes nothing when the AI says none fits', () => expect(chooseVideo(wanted, candidates, null)).toBeUndefined());
  it('falls back to the best score when there is no usable AI answer', () => {
    for (const pick of [undefined, 2, -1, 0.5]) expect(chooseVideo(wanted, candidates, pick)?.id).toBe('best');
  });
  it('falls back to nothing when no candidate matches', () => {
    expect(chooseVideo(wanted, [candidates[1]!], undefined)).toBeUndefined();
  });
});
