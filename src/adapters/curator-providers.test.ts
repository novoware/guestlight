// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClaudeCurator } from './curator-claude';
import { createGeminiCurator } from './curator-gemini';
import { strictSchema } from './curator-llm';
import { createOpenAiCurator } from './curator-openai';

const singer = { name: 'Queen', aliases: [], language: 'English' };
const text = JSON.stringify(singer);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('the Claude curator', () => {
  const answering = (stop_reason = 'end_turn') =>
    vi.fn(async (_p: Record<string, unknown>) => ({ stop_reason, content: [{ type: 'thinking' }, { type: 'text', text }] }));

  it('asks for JSON in a closed schema and reads the text', async () => {
    const create = answering();
    expect(await createClaudeCurator('k', undefined, { create }).singer('queen')).toEqual(singer);
    expect(create.mock.calls[0]![0]).toMatchObject({
      model: 'claude-opus-5-6',
      fallbacks: 'default',
      output_config: { format: { type: 'json_schema', schema: { additionalProperties: false } } },
    });
  });

  it('asks for no fallbacks from a model without them', async () => {
    const create = answering();
    await createClaudeCurator('k', 'claude-haiku-5-5', { create }).singer('queen');
    expect(create.mock.calls[0]![0]).not.toHaveProperty('fallbacks');
  });

  it('refuses a cut-off or declined answer', async () => {
    for (const reason of ['max_tokens', 'refusal']) {
      await expect(createClaudeCurator('k', 'm', { create: answering(reason) }).singer('q')).rejects.toMatchObject({ code: 'bad-answer' });
    }
  });

  it('works through the real SDK', async () => {
    const events = [
      { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ];
    const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
    const fetchFn = vi.fn(async (..._a: unknown[]) => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchFn);
    expect(await createClaudeCurator('key').singer('queen')).toEqual(singer);
    expect(String(fetchFn.mock.calls[0]![0])).toContain('api.anthropic.com');
  });
});

describe('the ChatGPT curator', () => {
  it('asks in strict mode, and reads the answer through the real SDK', async () => {
    const fetchFn = vi.fn(async (..._a: unknown[]) =>
      json({ id: 'r', object: 'response', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }] }),
    );
    vi.stubGlobal('fetch', fetchFn);
    expect(await createOpenAiCurator('key').singer('queen')).toEqual(singer);
    expect(String(fetchFn.mock.calls[0]![0])).toContain('api.openai.com');
    const sent = JSON.parse(String((fetchFn.mock.calls[0]![1] as RequestInit).body));
    expect(sent).toMatchObject({ model: 'gpt-6.2-sol', store: false, text: { format: { type: 'json_schema', strict: true } } });
  });

  it('refuses an unfinished answer', async () => {
    const curator = createOpenAiCurator('k', 'm', { create: async () => ({ status: 'incomplete', output_text: '{' }) });
    await expect(curator.singer('q')).rejects.toMatchObject({ code: 'bad-answer' });
  });

  it('requires every field, letting the optional ones be null', () => {
    const schema = strictSchema({
      type: 'object',
      properties: { a: { type: 'string' }, b: { type: 'string', enum: ['x'] } },
      required: ['a'],
    });
    expect(schema).toEqual({
      type: 'object',
      properties: { a: { type: 'string' }, b: { type: ['string', 'null'], enum: ['x', null] } },
      required: ['a', 'b'],
      additionalProperties: false,
    });
  });
});

describe('a busy model', () => {
  const busy = Object.assign(new Error('high demand'), { status: 503 });

  it('hands over to the lighter Gemini model, once, and says so', async () => {
    const create = vi.fn(async (p: Record<string, unknown>) => {
      if (p.model === 'gemini-3.8-flash') throw busy;
      return { output_text: text };
    });
    const curator = createGeminiCurator('k', undefined, { create });
    await curator.singer('q');
    expect(curator.takeNotice?.()).toContain('gemini-3.5-flash-lite');
    expect(curator.takeNotice?.()).toBeUndefined();
    await curator.singer('q');
    expect(create.mock.calls.map((c) => c[0].model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  });

  it('says which model is busy when there is no other to try', async () => {
    const create = async () => {
      throw busy;
    };
    await expect(createClaudeCurator('k', 'claude-opus-5-6', { create }).singer('q')).rejects.toMatchObject({
      code: 'busy',
      message: expect.stringContaining('claude-opus-5-6'),
    });
  });
});

describe('naming the song in one video', () => {
  const video = { title: 'Queen - Flash (Karaoke)', channel: 'c', durationSec: 200 };
  const answering = (body: unknown) => {
    const create = vi.fn(async (_p: Record<string, unknown>) => ({ output_text: JSON.stringify(body) }));
    return { create, curator: createGeminiCurator('k', 'm', { create }) };
  };

  it('sends the video’s title and channel, and reads the song', async () => {
    const { create, curator } = answering({ title: 'Flash', artist: 'Queen', language: 'English', genres: ['Rock'] });
    expect(await curator.describe(video)).toEqual({ title: 'Flash', artist: 'Queen', language: 'English', genres: ['Rock'] });
    expect(create.mock.calls[0]![0].input).toContain('Queen - Flash (Karaoke)');
  });

  it('gives nothing when the AI cannot tell', async () => {
    expect(await answering({ title: '', artist: '', language: '', genres: [] }).curator.describe(video)).toBeNull();
  });
});
