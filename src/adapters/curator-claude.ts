// The Curator over the Claude API, with the host's own key, called from the host's browser.

import { CuratorError, type Curator } from '../ports/Curator';
import { closedSchema, createLlmCurator } from './curator-llm';

export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-6';

// Models that can hand a declined request on to another model by themselves.
const HAS_FALLBACKS = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/;

export interface ClaudeMessage {
  stop_reason: string | null;
  content: { type: string; text?: string }[];
}

export interface ClaudeClient {
  create(params: Record<string, unknown>): Promise<ClaudeMessage>;
}

// The SDK is loaded the first time it is needed. It refuses to run in a browser unless told to,
// because the key is readable there: it is the host's own key, in the host's own browser.
function sdkClient(apiKey: string): ClaudeClient {
  return {
    async create(params) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      const ai = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
      return (await ai.beta.messages.stream(params as never).finalMessage()) as unknown as ClaudeMessage;
    },
  };
}

export function createClaudeCurator(
  apiKey: string,
  model: string = DEFAULT_CLAUDE_MODEL,
  client: ClaudeClient = sdkClient(apiKey),
): Curator {
  return createLlmCurator(model, {
    name: 'Claude',
    async send({ system, input, schema }, asked) {
      const message = await client.create({
        model: asked,
        max_tokens: 32000,
        system,
        messages: [{ role: 'user', content: input }],
        output_config: { format: { type: 'json_schema', schema: closedSchema(schema) } },
        ...(HAS_FALLBACKS.test(asked) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
      });
      if (message.stop_reason !== 'end_turn') {
        throw new CuratorError('bad-answer', `Claude did not finish its answer (${message.stop_reason}). Try asking for fewer songs.`);
      }
      return message.content.map((block) => (block.type === 'text' ? (block.text ?? '') : '')).join('');
    },
  });
}
