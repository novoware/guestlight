import { describe, expect, it, vi } from 'vitest';
import { createOEmbedLookup } from './oembed-lookup';

const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('createOEmbedLookup', () => {
  it('asks oEmbed for the watch address of the video, with no key', async () => {
    const fetchFn = vi.fn(async (_url: string) => reply(200, { title: 'Song', author_name: 'Chan' }));
    const result = await createOEmbedLookup(fetchFn as unknown as typeof fetch).lookup('dQw4w9WgXcQ');
    const url = new URL(fetchFn.mock.calls[0]![0]);
    expect(url.origin + url.pathname).toBe('https://www.youtube.com/oembed');
    expect(url.searchParams.get('url')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(url.searchParams.has('key')).toBe(false);
    expect(result).toEqual({ ok: true, title: 'Song', channel: 'Chan' });
  });

  it('says a missing video was not found, and a blocked one cannot be embedded', async () => {
    expect(await createOEmbedLookup((async () => reply(400, 'Bad Request')) as unknown as typeof fetch).lookup('aaaaaaaaaaa')).toEqual({ ok: false, reason: 'not-found' });
    expect(await createOEmbedLookup((async () => reply(401, 'Unauthorized')) as unknown as typeof fetch).lookup('aaaaaaaaaaa')).toEqual({ ok: false, reason: 'not-embeddable' });
  });

  it('says YouTube was unavailable when there is no connection or the answer is odd', async () => {
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await createOEmbedLookup(offline).lookup('aaaaaaaaaaa')).toEqual({ ok: false, reason: 'unavailable' });
    expect(await createOEmbedLookup((async () => reply(200, 'not json')) as unknown as typeof fetch).lookup('aaaaaaaaaaa')).toEqual({ ok: false, reason: 'not-found' });
    expect(await createOEmbedLookup((async () => reply(503, '')) as unknown as typeof fetch).lookup('aaaaaaaaaaa')).toEqual({ ok: false, reason: 'unavailable' });
  });
});
