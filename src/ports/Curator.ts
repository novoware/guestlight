// The AI curator. Adapters return answers already checked by core/curator.ts. The AI is shown
// video titles, channels and lengths, never ids, and answers with positions in what it was shown,
// so it cannot supply a video.

import type { Identified, Suggestion } from '../core/curator';

export type CuratorErrorCode =
  | 'bad-key' // the key is missing or wrong
  | 'quota' // the free tier's limit is used up for now
  | 'unavailable' // no AI here: unsupported browser, or a model that is not there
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
  suggest(request: SuggestRequest): Promise<Suggestion[]>;
  // Which song each video is a karaoke version of, for videos of one singer. Videos that are not
  // karaoke, or are by someone else, are left out.
  identify(artist: string, videos: readonly VideoFacts[]): Promise<Identified[]>;
  // For each song, the position of its best karaoke video, or null when none fits.
  pick(choices: readonly { song: Suggestion; videos: readonly VideoFacts[] }[]): Promise<(number | null)[]>;
}
