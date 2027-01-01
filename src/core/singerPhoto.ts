// Which Wikipedia page shows a singer, for Studio to offer the host. The rules started in
// scripts/build-artist-images.mjs: no disambiguation pages, a photo is required, and some
// singers' names need a particular page. Nothing here is saved without the host's say.

import { creditsOf } from './artists';
import { normalizeArtist } from './library';
import type { Artist, Song } from './model';

export interface Singer {
  key: string; // artistKey
  name: string;
  aliases: string[];
  languages: string[];
}

export type Wiki = 'en' | 'zh' | 'ja' | 'ko';

export interface PhotoPage {
  title: string;
  description: string;
  pageUrl: string;
  imageUrl?: string;
  disambiguation: boolean;
}

// Page titles where the singer's name alone would land on the wrong page.
const PAGE: Record<string, string> = { queen: 'Queen (band)', journey: 'Journey (band)', kamikazee: 'Kamikazee (band)', psy: 'Psy' };

export function singersWithoutPhoto(songs: readonly Song[]): Singer[] {
  const bySinger = new Map<string, { artist: Artist; mine: Song[] }>();
  for (const s of songs) {
    for (const artist of creditsOf(s)) {
      const key = normalizeArtist(artist.name);
      const entry = bySinger.get(key) ?? { artist, mine: [] };
      entry.mine.push(s);
      bySinger.set(key, entry);
    }
  }
  return [...bySinger]
    .filter(([key, { artist, mine }]) => !mine.some((s) => (s.artistKey === key ? s.artistImage : artist.image)))
    .map(([key, { artist, mine }]) => ({
      key,
      name: artist.name,
      // A song's aliases hold title spellings too; the singer's names are the ones on every song.
      aliases: [...new Set([
        ...(artist.aliases ?? []),
        ...(mine[0]!.aliases ?? []).filter((a) => mine.every((s) => s.aliases?.includes(a))),
      ])],
      languages: [...new Set(mine.map((s) => s.language).filter(Boolean))],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const HAN = /[\u3400-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;
const HANGUL = /[\uac00-\ud7af]/;

const WIKIS: { wiki: Wiki; script: RegExp; language: RegExp }[] = [
  { wiki: 'zh', script: HAN, language: /chinese|cantonese|mandarin/i },
  { wiki: 'ja', script: new RegExp(`${KANA.source}|${HAN.source}`), language: /japanese/i },
  { wiki: 'ko', script: HANGUL, language: /korean/i },
];

export function photoSearches(singer: Singer): { wiki: Wiki; query: string }[] {
  const names = [singer.name, ...singer.aliases];
  const said = singer.languages.join(' ');
  const has = (script: RegExp) => names.some((n) => script.test(n));
  const latin = names.find((n) => !HAN.test(n) && !KANA.test(n) && !HANGUL.test(n)) ?? singer.name;

  const searches: { wiki: Wiki; query: string }[] = [];
  const known = PAGE[normalizeArtist(singer.name)];
  if (known) searches.push({ wiki: 'en', query: known });
  searches.push({ wiki: 'en', query: latin });
  for (const { wiki, script, language } of WIKIS) {
    // Chinese characters alone do not say Japanese: that needs kana or the language.
    const wanted = language.test(said) || (wiki === 'zh' ? has(HAN) && !/japanese|korean/i.test(said) : wiki === 'ja' ? has(KANA) : has(HANGUL));
    if (wanted) searches.push({ wiki, query: names.find((n) => script.test(n)) ?? singer.name });
  }
  return searches;
}

const MUSICIAN =
  /singer|\bband\b|rapper|musician|\bgroup\b|\bduo\b|songwriter|vocalist|歌手|樂隊|乐队|樂團|乐团|組合|组合|バンド|ミュージシャン|グループ|가수|밴드|그룹/i;
// Works named after a singer are not the singer.
const WORK = /\balbum\b|\bsong\b|\bsingle\b|\btour\b|\bfilm\b|專輯|专辑|歌曲|單曲|单曲|演唱會|演唱会|電影|电影|アルバム|シングル|楽曲|앨범|노래/i;

const squeeze = (name: string) => normalizeArtist(name.replace(/\s*[(（][^)）]*[)）]\s*$/, '')).replace(/\s/g, '');

// Pages worth offering, best first. A page counts if it carries one of the singer's names or
// says it is about a musician (their page may be titled in another spelling).
export function rankPhotoPages(singer: Singer, pages: readonly PhotoPage[]): PhotoPage[] {
  const name = squeeze(singer.name);
  const aliases = singer.aliases.map(squeeze);
  const known = PAGE[normalizeArtist(singer.name)];
  const seen = new Set<string>();
  return pages
    .flatMap((page) => {
      if (page.disambiguation || !page.imageUrl?.startsWith('https://') || seen.has(page.pageUrl)) return [];
      seen.add(page.pageUrl);
      if (WORK.test(page.description) || WORK.test(page.title)) return [];
      const title = squeeze(page.title);
      const named = title === name ? 100 : aliases.includes(title) ? 80 : 0;
      const musician = MUSICIAN.test(page.description) ? 50 : 0;
      const score = named + musician + (page.title === known ? 200 : 0);
      return score > 0 ? [{ page, score }] : [];
    })
    .sort((a, b) => b.score - a.score)
    .map((p) => p.page);
}
