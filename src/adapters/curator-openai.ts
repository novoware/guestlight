// The Curator over the OpenAI API (the models behind ChatGPT), with the host's own key, called
// from the host's browser.

import { CuratorError, type Curator } from '../ports/Curator';
import { createLlmCurator, strictSchema } from './curator-llm';

export const DEFAULT_OPENAI_MODEL = 'gpt-6.2-sol';

export interface OpenAiResponse {
  status?: string;
  output_text?: string;
}

export interface OpenAiClient {
  create(params: Record<string, unknown>): Promise<OpenAiResponse>;
}

// Loaded the first time it is needed. Like Claude's, the SDK must be told it is in a browser.
function sdkClient(apiKey: string): OpenAiClient {
  return {
    async create(params) {
      const { default: OpenAI } = await import('openai');
      const ai = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });
      return (await ai.responses.create(params as never)) as unknown as OpenAiResponse;
    },
  };
}

export function createOpenAiCurator(
  apiKey: string,
  model: string = DEFAULT_OPENAI_MODEL,
  client: OpenAiClient = sdkClient(apiKey),
): Curator {
  return createLlmCurator(model, {
    name: 'ChatGPT',
    async send({ system, input, schema }, asked) {
      const response = await client.create({
        model: asked,
        instructions: system,
        input,
        text: { format: { type: 'json_schema', name: 'answer', strict: true, schema: strictSchema(schema) } },
        store: false,
      });
      if (response.status !== 'completed') {
        throw new CuratorError('bad-answer', 'ChatGPT did not finish its answer. Try asking for fewer songs.');
      }
      return response.output_text ?? ''; // empty for a refusal, which reads as an unusable answer
    },
  });
}
