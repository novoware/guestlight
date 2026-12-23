import type { LinkLookupResult } from '../core/linkSongs';
import type { LinkLookup } from '../ports/LinkLookup';

// A LinkLookup for tests: knows only the videos it is given (by id), and records what was asked.
// A video it does not know is "not found".
export interface FakeLinks extends LinkLookup {
  asked: string[];
  set(videoId: string, result: LinkLookupResult): void;
  hold(): () => void; // answers wait until the returned function is called
}

export function createFakeLinks(known: Record<string, LinkLookupResult> = {}): FakeLinks {
  const answers = new Map(Object.entries(known));
  const asked: string[] = [];
  let gate: Promise<void> | null = null;
  return {
    asked,
    set: (id, result) => void answers.set(id, result),
    hold() {
      let release!: () => void;
      gate = new Promise<void>((resolve) => (release = resolve));
      return () => {
        release();
        gate = null;
      };
    },
    async lookup(videoId) {
      asked.push(videoId);
      if (gate) await gate;
      return answers.get(videoId) ?? { ok: false, reason: 'not-found' };
    },
  };
}
