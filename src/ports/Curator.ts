// The AI curator. Adapters return answers already checked by core/curator.ts. The AI is shown
// video titles, channels and lengths, never ids, and answers with positions in what it was shown,
// so it cannot supply a video.

import type { Identified, SingerName, Suggestion } from '../core/curator';

export type AiProvider = 'gemini' | 'claude' | 'openai';

export const AI_PROVIDERS: readonly { id: AiProvider; name: string }[] = [
  { id: 'gemini', name: 'Gemini' },
  { id: 'claude', name: 'Claude' },
  { id: 'openai', name: 'ChatGPT' },
];

export type CuratorErrorCode =
  | 'bad-key' // the key is missing or wrong
  | 'quota' // the limit or credit is used up for now
  | 'busy' // the model is overloaded
  | 'unavailable' // a model that is not there
  | 'network'
  | 'bad-answer' // the AI answered, but not in the shape asked for
  | 'other';

export class CuratorError extends Error {
  constructor(
    readonly code: CuratorErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CuratorError';
  }
}

export interface VideoFacts {
  title: string;
  channel: string;
  durationSec: number;
}

export interface SuggestRequest {
  prompt: string; // the host's own words
  have: readonly { title: string; artist: string }[]; // songs not to suggest again
  genres: readonly string[]; // spellings to prefer
  languages: readonly string[];
}

export interface Curator {
  // Something the host should be told about the last answers, once.
  takeNotice?(): string | undefined;
  // Who the host meant: "Eason Chan" and "陳奕迅" are the same singer.
  singer(typed: string): Promise<SingerName>;
  suggest(request: SuggestRequest): Promise<Suggestion[]>;
  // Which song one video is, with its tags; null when the AI cannot tell.
  describe(video: VideoFacts): Promise<Suggestion | null>;
  // Which song each video is a karaoke version of, for videos of one singer. Videos that are not
  // karaoke, or are by someone else, are left out.
  identify(singer: SingerName, videos: readonly VideoFacts[]): Promise<Identified[]>;
  // For each song, the position of its best karaoke video, null when none fits, or undefined
  // when the AI gave no answer for it.
  pick(choices: readonly { song: Suggestion; videos: readonly VideoFacts[] }[]): Promise<(number | null | undefined)[]>;
}
