import { describe, expect, it } from 'vitest';
import type { Suggestion } from './curator';
import {
  addToInbox, chooseInInbox, editInInbox, foundInInbox, markInInbox, parseInbox, removeFinished, toSearch,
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
    const found = foundInInbox(one(), 'k1', [video], video.id);
    expect(found[0]).toMatchObject({ status: 'found', videoId: video.id, candidates: [video] });
    expect(toSearch(found)).toEqual([]);
    expect(foundInInbox(one(), 'k1', [video], undefined)[0]).toMatchObject({ status: 'not-found' });
  });

  it('lets the host pick another candidate, but never an id that was not offered', () => {
    const found = foundInInbox(one(), 'k1', [video], undefined);
    expect(chooseInInbox(found, 'k1', video.id)[0]).toMatchObject({ status: 'found', videoId: video.id });
    expect(chooseInInbox(found, 'k1', 'zzzzzzzzzzz')).toEqual(found);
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
    const items = foundInInbox(one(), 'k1', [video], video.id);
    expect(parseInbox(JSON.stringify(items))).toEqual(items);
    for (const text of [undefined, '', '{', '{}', '[null,1,{"key":"x"}]']) expect(parseInbox(text)).toEqual([]);
  });
});
