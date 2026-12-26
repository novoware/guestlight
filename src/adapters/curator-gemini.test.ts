// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CuratorError } from '../ports/Curator';
import { createGeminiCurator, type GeminiClient } from './curator-gemini';

const videos = [
  { title: 'A (Karaoke)', channel: 'c', durationSec: 200 },
  { title: 'B (Karaoke)', channel: 'c', durationSec: 210 },
];

function answering(body: unknown) {
  const create = vi.fn(async (_params: Record<string, unknown>) => ({ output_text: JSON.stringify(body) }));
  return { create, curator: createGeminiCurator('k', 'm', { create }) };
}

const failing = (error: unknown): GeminiClient => ({
  create: async () => {
    throw error;
  },
});

afterEach(() => vi.unstubAllGlobals());

describe('the Gemini curator', () => {
  it('asks for JSON in a schema and reads the songs', async () => {
    const { create, curator } = answering({ songs: [{ title: 'Flash', artist: 'Queen', language: 'English', genres: [] }] });
    const songs = await curator.suggest({ prompt: '80s rock', have: [{ title: 'X', artist: 'Y' }], genres: ['Rock'], languages: [] });
    expect(songs).toEqual([{ title: 'Flash', artist: 'Queen', language: 'English', genres: [] }]);
    const params = create.mock.calls[0]![0];
    expect(params).toMatchObject({ model: 'm', store: false, response_format: { type: 'text', mime_type: 'application/json' } });
    expect(params.input).toContain('80s rock');
    expect(params.input).toContain('Y - X');
  });

  it('turns picks into positions, -1 into none, and nonsense into no answer', async () => {
    const { curator } = answering({ picks: [{ song: 0, video: 1 }, { song: 1, video: -1 }, { song: 2, video: 9 }] });
    const song = { title: 'A', artist: 'x', language: '', genres: [] };
    const choice = { song, videos };
    expect(await curator.pick([choice, choice, choice, choice])).toEqual([1, null, undefined, undefined]);
  });

  it('repeats what was typed when the singer is unknown to it', async () => {
    const { curator } = answering({ name: '' });
    expect(await curator.singer(' Nobody ')).toEqual({ name: 'Nobody', aliases: [], language: '' });
  });

  it.each([
    [{ status: 401 }, 'bad-key'],
    [{ status: 429 }, 'quota'],
    [{ status: 404 }, 'unavailable'],
    [{ status: 503 }, 'other'],
    [new TypeError('fetch failed'), 'network'],
  ])('explains %o', async (error, code) => {
    await expect(createGeminiCurator('k', 'm', failing(error)).singer('x')).rejects.toMatchObject({ code });
  });

  it('says so when the answer is not JSON', async () => {
    const curator = createGeminiCurator('k', 'm', { create: async () => ({ output_text: 'sorry' }) });
    await expect(curator.singer('x')).rejects.toBeInstanceOf(CuratorError);
  });

  it('reads the answer through the real SDK', async () => {
    const fetchFn = vi.fn(async (..._args: unknown[]) =>
      new Response(
        JSON.stringify({
          id: 'i1',
          status: 'completed',
          steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"name":"Queen","aliases":[],"language":"English"}' }] }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchFn);
    expect(await createGeminiCurator('key-123').singer('queen')).toMatchObject({ name: 'Queen', language: 'English' });
    const [first] = fetchFn.mock.calls[0]!;
    expect(String(first instanceof Request ? first.url : first)).toContain('generativelanguage.googleapis.com');
  });
});
