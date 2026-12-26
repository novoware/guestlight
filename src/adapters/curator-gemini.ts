// The Curator over the Gemini API, with the host's own key, called from the host's browser.

import type { Curator } from '../ports/Curator';
import { createLlmCurator } from './curator-llm';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

export interface GeminiClient {
  create(params: Record<string, unknown>): Promise<{ output_text?: string }>;
}

// The SDK is loaded the first time it is needed, so opening Studio does not download it.
function sdkClient(apiKey: string): GeminiClient {
  return {
    async create(params) {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey });
      return (await ai.interactions.create(params as never)) as { output_text?: string };
    },
  };
}

export function createGeminiCurator(
  apiKey: string,
  model: string = DEFAULT_GEMINI_MODEL,
  client: GeminiClient = sdkClient(apiKey),
): Curator {
  return createLlmCurator(model, {
    name: 'Gemini',
    fallbackModel: GEMINI_FALLBACK_MODEL,
    async send({ system, input, schema }, asked) {
      const answer = await client.create({
        model: asked,
        system_instruction: system,
        input,
        response_format: { type: 'text', mime_type: 'application/json', schema },
        store: false,
      });
      return answer.output_text ?? '';
    },
  });
}
