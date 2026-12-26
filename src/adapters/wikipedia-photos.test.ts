import { describe, expect, it, vi } from 'vitest';
import { createWikipediaPhotos } from './wikipedia-photos';

const answering = (body: unknown, status = 200) =>
  vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status }));

const noWait = async () => undefined;

describe('Wikipedia singer photos', () => {
  it('searches the chosen Wikipedia and reads the pages in search order', async () => {
    const fetchFn = answering({
      query: {
        pages: [
          { index: 2, title: 'B', fullurl: 'https://zh.wikipedia.org/wiki/B', pageprops: { disambiguation: '' } },
          { index: 1, title: 'A', fullurl: 'https://zh.wikipedia.org/wiki/A', description: '歌手', thumbnail: { source: 'https://img/a.jpg' } },
        ],
      },
    });
    const pages = await createWikipediaPhotos(fetchFn as unknown as typeof fetch, noWait).search('zh', '陳奕迅');
    const url = new URL(fetchFn.mock.calls[0]![0]);
    expect(url.host).toBe('zh.wikipedia.org');
    expect(url.searchParams.get('gsrsearch')).toBe('陳奕迅');
    expect(url.searchParams.get('origin')).toBe('*');
    expect(pages).toEqual([
      { title: 'A', description: '歌手', pageUrl: 'https://zh.wikipedia.org/wiki/A', imageUrl: 'https://img/a.jpg', disambiguation: false },
      { title: 'B', description: '', pageUrl: 'https://zh.wikipedia.org/wiki/B', disambiguation: true },
    ]);
  });

  it('gives no pages when nothing matches', async () => {
    const photos = createWikipediaPhotos(answering({ batchcomplete: true }) as unknown as typeof fetch, noWait);
    expect(await photos.search('en', 'zzz')).toEqual([]);
  });

  it('throws when Wikipedia refuses', async () => {
    const photos = createWikipediaPhotos(answering({}, 500) as unknown as typeof fetch, noWait);
    await expect(photos.search('en', 'x')).rejects.toThrow('500');
  });

  it('waits as long as Wikipedia asks when it is busy, then tries again', async () => {
    const waits: number[] = [];
    const replies = [new Response('', { status: 429, headers: { 'Retry-After': '7' } }), new Response('{}')];
    const fetchFn = vi.fn(async () => replies.shift()!);
    const photos = createWikipediaPhotos(fetchFn as unknown as typeof fetch, async (ms) => void waits.push(ms));
    expect(await photos.search('en', 'x')).toEqual([]);
    expect(waits).toContain(7000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('gives up after a few tries', async () => {
    const fetchFn = answering({}, 429);
    await expect(createWikipediaPhotos(fetchFn as unknown as typeof fetch, noWait).search('en', 'x')).rejects.toThrow('429');
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });
});
