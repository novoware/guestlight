import type { Identified, SingerName, Suggestion } from '../core/curator';
import type { Curator, CuratorError, SuggestRequest } from '../ports/Curator';

// A Curator for tests: answers what it is told to, and records what was asked.
export function createFakeCurator(
  answers: {
    singer?: SingerName;
    suggestions?: Suggestion[];
    identified?: Identified[];
    picks?: (number | null | undefined)[];
  } = {},
) {
  const asked = { suggest: [] as SuggestRequest[], singer: [] as string[], keys: [] as string[] };
  let failure: CuratorError | null = null;
  const check = () => {
    if (failure) throw failure;
  };
  const curator: Curator = {
    async singer(typed) {
      asked.singer.push(typed);
      check();
      return answers.singer ?? { name: typed, aliases: [], language: 'English' };
    },
    async suggest(request) {
      asked.suggest.push(request);
      check();
      return answers.suggestions ?? [];
    },
    async identify() {
      check();
      return answers.identified ?? [];
    },
    async pick(choices) {
      check();
      return choices.map((_, i) => answers.picks?.[i]);
    },
  };
  return { curator, asked, failWith: (error: CuratorError | null) => (failure = error) };
}
