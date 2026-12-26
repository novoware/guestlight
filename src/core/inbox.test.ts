import { describe, expect, it } from 'vitest';
import type { Suggestion } from './curator';
import {
  addFoundToInbox, addToInbox, chooseInInbox, dropStale, editInInbox, pickInInbox, foundInInbox, markInInbox, parseInbox, removeFinished, toSearch,
  type InboxItem,
} from './inbox';
import type { YouTubeVideo } from './youtubeVideo';

const suggestion: Suggestion = { title: 'Flash', artist: 'Queen', language: 'English', genres: [] };
const video: YouTubeVideo = {
  id: 'aaaaaaaaaaa', title: 'Queen - Flash (Karaoke)', channel: 'c', durationSec: 180,
  embeddable: true, ageRestricted: false, isPublic: true, isLive: false,
};
const one = (): InboxItem[] => addToInbox([], [suggestion], () => 'k1');

describe('inbox', () => {
  it('starts each suggestion waiting to be searched', () => {
    expect(one()).toEqual([{ key: 'k1', suggestion, status: 'waiting', candidates: [] }]);
    expect(toSearch(one())).toHaveLength(1);
  });

  it('records a search: found with the chosen video, or not found', () => {
    const found = foundInInbox(one(), 'k1', [video], video.id, 5);
    expect(found[0]).toMatchObject({ status: 'found', videoId: video.id, candidates: [video], foundAt: 5 });
    expect(toSearch(found)).toEqual([]);
    expect(foundInInbox(one(), 'k1', [video], undefined, 5)[0]).toMatchObject({ status: 'not-found' });
  });

  it('lets the host pick another candidate, but never an id that was not offered', () => {
    const found = foundInInbox(one(), 'k1', [video], undefined, 5);
    expect(chooseInInbox(found, 'k1', video.id)[0]).toMatchObject({ status: 'found', videoId: video.id });
    expect(chooseInInbox(found, 'k1', 'zzzzzzzzzzz')).toEqual(found);
  });

  it('takes the AI pick, unless the host has already decided', () => {
    const found = foundInInbox(one(), 'k1', [video], video.id, 5);
    expect(pickInInbox(found, 'k1', null)[0]!.status).toBe('not-found');
    expect(pickInInbox(found, 'k1', undefined)).toEqual(found);
    const added = markInInbox(found, 'k1', 'added');
    expect(pickInInbox(added, 'k1', null)).toEqual(added);
  });

  it('takes songs that arrive with their video', () => {
    const items = addFoundToInbox([], [{ suggestion, candidates: [video] }], () => 'k2', 9);
    expect(items[0]).toMatchObject({ status: 'found', videoId: video.id, foundAt: 9 });
  });

  it('forgets video facts older than 30 days, keeping what the host decided', () => {
    const day = 86_400_000;
    const found = foundInInbox(one(), 'k1', [video], video.id, 0);
    expect(dropStale(found, 30 * day)).toEqual(found);
    expect(dropStale(found, 31 * day)[0]).toEqual({ key: 'k1', suggestion, status: 'waiting', candidates: [] });
    expect(dropStale(markInInbox(found, 'k1', 'rejected'), 31 * day)[0]!.status).toBe('rejected');
  });

  it('edits, rejects, restores and clears', () => {
    const edited = editInInbox(one(), 'k1', { title: 'Flash!' });
    expect(edited[0]!.suggestion.title).toBe('Flash!');
    const rejected = markInInbox(edited, 'k1', 'rejected');
    expect(toSearch(rejected)).toEqual([]);
    expect(removeFinished(rejected)).toEqual([]);
    expect(removeFinished(markInInbox(one(), 'k1', 'added'))).toEqual([]);
    expect(removeFinished(one())).toHaveLength(1);
  });

  it('reads back what was stored, dropping anything damaged', () => {
    const items = foundInInbox(one(), 'k1', [video], video.id, 5);
    expect(parseInbox(JSON.stringify(items))).toEqual(items);
    for (const text of [undefined, '', '{', '{}', '[null,1,{"key":"x"}]']) expect(parseInbox(text)).toEqual([]);
  });
});
