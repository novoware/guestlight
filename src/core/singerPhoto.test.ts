import { describe, expect, it } from 'vitest';
import { normalizeArtist } from './library';
import type { Song } from './model';
import { photoSearches, rankPhotoPages, singersWithoutPhoto, type PhotoPage } from './singerPhoto';

let n = 0;
const song = (artist: string, over: Partial<Song> = {}): Song => ({
  id: `id${++n}`, title: `t${n}`, artist, artistKey: normalizeArtist(artist), language: 'English', genres: [],
  durationSec: 200, channel: 'c', addedAt: 0, addedBy: 'host', status: 'live', refreshedAt: 0, ...over,
});
const page = (title: string, description: string, over: Partial<PhotoPage> = {}): PhotoPage => ({
  title, description, pageUrl: `https://w/${title}`, imageUrl: `https://img/${title}.jpg`, disambiguation: false, ...over,
});

describe('singersWithoutPhoto', () => {
  it('lists each singer once, with their other names and languages, by name', () => {
    const singers = singersWithoutPhoto([
      song('陳奕迅', { aliases: ['Eason Chan'], language: 'Cantonese' }),
      song('陳奕迅', { aliases: ['Eason Chan', 'Ten Years'], language: 'Chinese' }),
      song('Abba'),
      song('Queen', { artistImage: 'https://img/q.jpg' }),
      song('Queen'),
    ]);
    expect(singers).toEqual([
      { key: 'abba', name: 'Abba', aliases: [], languages: ['English'] },
      // Only names on every song are the singer's: the rest are title spellings.
      { key: '陳奕迅', name: '陳奕迅', aliases: ['Eason Chan'], languages: ['Cantonese', 'Chinese'] },
    ]);
  });
});

describe('photoSearches', () => {
  const singer = (name: string, aliases: string[] = [], languages: string[] = ['English']) => ({ key: name, name, aliases, languages });

  it('searches English Wikipedia, with the page that is known to be right first', () => {
    expect(photoSearches(singer('Queen'))).toEqual([
      { wiki: 'en', query: 'Queen (band)' },
      { wiki: 'en', query: 'Queen' },
    ]);
  });
  it('adds Chinese Wikipedia, using each name where it belongs', () => {
    expect(photoSearches(singer('陳奕迅', ['Eason Chan'], ['Cantonese']))).toEqual([
      { wiki: 'en', query: 'Eason Chan' },
      { wiki: 'zh', query: '陳奕迅' },
    ]);
    expect(photoSearches(singer('Eason Chan', [], ['Cantonese']))).toEqual([
      { wiki: 'en', query: 'Eason Chan' },
      { wiki: 'zh', query: 'Eason Chan' },
    ]);
  });
  it('knows Japanese and Korean by their letters or the language', () => {
    expect(photoSearches(singer('あいみょん', [], ['Japanese'])).map((s) => s.wiki)).toEqual(['en', 'ja']);
    expect(photoSearches(singer('아이유', ['IU'], ['Korean']))).toEqual([
      { wiki: 'en', query: 'IU' },
      { wiki: 'ko', query: '아이유' },
    ]);
  });
});

describe('rankPhotoPages', () => {
  const singer = { key: '陳奕迅', name: '陳奕迅', aliases: ['Eason Chan'], languages: ['Cantonese'] };

  it('leaves out disambiguation pages, pages with no photo, and albums or tours', () => {
    expect(
      rankPhotoPages(singer, [
        page('Eason Chan', 'Topics referred to by the same term', { disambiguation: true }),
        page('陳奕迅', '香港男歌手', { imageUrl: undefined }),
        page('陳奕迅 (專輯)', '陳奕迅專輯'),
        page('Eason Chan (album)', '2001 album by a Hong Kong singer'),
      ]),
    ).toEqual([]);
  });

  it('puts the singer’s own page first, and keeps a musician under another spelling', () => {
    const ranked = rankPhotoPages(singer, [
      page('Eason', 'village in England'),
      page('陈奕迅', '香港男歌手、演員'),
      page('Eason Chan', 'Hong Kong singer'),
    ]);
    expect(ranked.map((p) => p.title)).toEqual(['Eason Chan', '陈奕迅']);
  });

  it('prefers the band over the word, and shows a page once', () => {
    const queen = { key: 'queen', name: 'Queen', aliases: [], languages: ['English'] };
    const band = page('Queen (band)', 'British rock band');
    expect(rankPhotoPages(queen, [page('Queen', 'female monarch'), band, band]).map((p) => p.title)).toEqual(['Queen (band)', 'Queen']);
  });
});
