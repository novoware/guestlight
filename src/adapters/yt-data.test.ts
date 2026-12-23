import { describe, expect, it, vi } from 'vitest';
import { YouTubeError } from '../ports/YouTubeData';
import { createYouTubeData } from './yt-data';

const KEY = 'test-key-123';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  snippet: { title: `Title ${id}`, channelTitle: 'Chan', liveBroadcastContent: 'none' },
  contentDetails: { duration: 'PT3M20S' },
  status: { embeddable: true, privacyStatus: 'public' },
  ...over,
});

describe('createYouTubeData', () => {
  it('asks videos.list for the snippet, length and embedding facts, with the key', async () => {
    const fetchFn = vi.fn(async (_url: string) => reply({ items: [item('aaaaaaaaaaa')] }));
    const data = createYouTubeData(KEY, fetchFn as unknown as typeof fetch);
    const found = await data.videos(['aaaaaaaaaaa']);
    const url = new URL(fetchFn.mock.calls[0]![0]);
    expect(url.pathname).toBe('/youtube/v3/videos');
    expect(url.searchParams.get('part')).toBe('snippet,contentDetails,status');
    expect(url.searchParams.get('id')).toBe('aaaaaaaaaaa');
    expect(url.searchParams.get('key')).toBe(KEY);
    expect(found).toEqual([
      {
        id: 'aaaaaaaaaaa', title: 'Title aaaaaaaaaaa', channel: 'Chan', durationSec: 200,
        embeddable: true, ageRestricted: false, isPublic: true, isLive: false,
      },
    ]);
  });

  it('reads embedding, age restriction, privacy and live status', async () => {
    const fetchFn = vi.fn(async () =>
      reply({
        items: [
          item('bbbbbbbbbbb', { status: { embeddable: false, privacyStatus: 'public' } }),
          item('ccccccccccc', { contentDetails: { duration: 'PT1M', contentRating: { ytRating: 'ytAgeRestricted' } } }),
          item('ddddddddddd', { status: { embeddable: true, privacyStatus: 'private' } }),
          item('eeeeeeeeeee', { snippet: { title: 'L', channelTitle: 'C', liveBroadcastContent: 'live' } }),
        ],
      }),
    );
    const found = await createYouTubeData(KEY, fetchFn as unknown as typeof fetch).videos(['bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee']);
    expect(found.map((v) => [v.embeddable, v.ageRestricted, v.isPublic, v.isLive])).toEqual([
      [false, false, true, false],
      [true, true, true, false],
      [true, false, false, false],
      [true, false, true, true],
    ]);
  });

  it('leaves out ids YouTube does not know and keeps the order asked for', async () => {
    const fetchFn = vi.fn(async () => reply({ items: [item('ccccccccccc'), item('aaaaaaaaaaa')] }));
    const found = await createYouTubeData(KEY, fetchFn as unknown as typeof fetch).videos(['aaaaaaaaaaa', 'missingmiss', 'ccccccccccc']);
    expect(found.map((v) => v.id)).toEqual(['aaaaaaaaaaa', 'ccccccccccc']);
  });

  it('asks in batches of 50 and makes no call for no ids', async () => {
    const fetchFn = vi.fn(async () => reply({ items: [] }));
    const data = createYouTubeData(KEY, fetchFn as unknown as typeof fetch);
    await data.videos([]);
    expect(fetchFn).not.toHaveBeenCalled();
    await data.videos(Array.from({ length: 120 }, (_, i) => `id${String(i).padStart(9, '0')}`));
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('searches only embeddable videos, then looks every result up with videos.list', async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn(async (url: string) => {
      calls.push(new URL(url).pathname);
      if (url.includes('/search')) return reply({ items: [{ id: { videoId: 'aaaaaaaaaaa' } }, { id: { videoId: 'bbbbbbbbbbb' } }, { id: {} }] });
      return reply({ items: [item('aaaaaaaaaaa'), item('bbbbbbbbbbb')] });
    });
    const found = await createYouTubeData(KEY, fetchFn as unknown as typeof fetch).search('queen karaoke');
    expect(calls).toEqual(['/youtube/v3/search', '/youtube/v3/videos']);
    const searchUrl = new URL(fetchFn.mock.calls[0]![0]);
    expect(searchUrl.searchParams.get('q')).toBe('queen karaoke');
    expect(searchUrl.searchParams.get('type')).toBe('video');
    expect(searchUrl.searchParams.get('videoEmbeddable')).toBe('true');
    expect(found.map((v) => v.id)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  });

  it('skips videos.list when a search finds nothing', async () => {
    const fetchFn = vi.fn(async () => reply({ items: [] }));
    expect(await createYouTubeData(KEY, fetchFn as unknown as typeof fetch).search('zzz')).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  describe('errors', () => {
    const failWith = async (status: number, body: unknown) => {
      const fetchFn = vi.fn(async () => reply(body, status));
      return createYouTubeData(KEY, fetchFn as unknown as typeof fetch).videos(['aaaaaaaaaaa']).catch((e: unknown) => e);
    };

    it('says the quota is used up', async () => {
      const e = await failWith(403, { error: { errors: [{ reason: 'quotaExceeded' }] } });
      expect(e).toBeInstanceOf(YouTubeError);
      expect((e as YouTubeError).code).toBe('quota');
    });
    it('says the key is wrong', async () => {
      const e = await failWith(400, { error: { message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'badRequest' }] } });
      expect((e as YouTubeError).code).toBe('bad-key');
    });
    it('says the API is not turned on', async () => {
      const e = await failWith(403, { error: { errors: [{ reason: 'accessNotConfigured' }] } });
      expect((e as YouTubeError).code).toBe('not-enabled');
    });
    it('treats a site restriction as a key problem', async () => {
      const e = await failWith(403, { error: { message: 'Requests from referer <empty> are blocked.', errors: [{ reason: 'forbidden' }] } });
      expect((e as YouTubeError).code).toBe('bad-key');
    });
    it('reports anything else as other', async () => {
      expect(((await failWith(500, {})) as YouTubeError).code).toBe('other');
    });
    it('reports no connection', async () => {
      const fetchFn = vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      });
      const e = await createYouTubeData(KEY, fetchFn as unknown as typeof fetch).videos(['aaaaaaaaaaa']).catch((x: unknown) => x);
      expect((e as YouTubeError).code).toBe('network');
    });
    it('never puts the key in an error message', async () => {
      for (const e of [await failWith(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }), await failWith(500, {})]) {
        expect((e as Error).message).not.toContain(KEY);
      }
    });
  });
});
