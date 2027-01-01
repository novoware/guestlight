import { useCallback, useEffect, useRef, useState } from 'react';
import {
  karaokeQuery, librarySinger, newSuggestions, songAliases, suggestionKey, type SingerName, type Suggestion,
} from '../../core/curator';
import {
  addFoundToInbox, addToInbox, dropStale, foundInInbox, parseInbox, pickInInbox, toSearch, type InboxItem,
} from '../../core/inbox';
import { normalizeArtist, singerProfile } from '../../core/library';
import { addSong, type LibraryData } from '../../core/libraryEdit';
import { chooseVideo, matchScore, usableCandidates } from '../../core/matching';
import { suggestTags } from '../../core/taxonomy';
import { songFromVideo, videoProblem, type YouTubeVideo } from '../../core/youtubeVideo';
import { CuratorError, type Curator } from '../../ports/Curator';
import type { YouTubeData } from '../../ports/YouTubeData';
import type { Apply } from './messages';
import { useStudioPorts } from './studioPorts';
import { describeYouTubeError } from './useYouTube';

const BATCH = 5; // songs searched between two questions to the AI
const KEPT = 5; // videos kept for each song

const describe = (e: unknown) => (e instanceof CuratorError ? e.message : describeYouTubeError(e));

const facts = (videos: readonly YouTubeVideo[]) =>
  videos.map(({ title, channel, durationSec }) => ({ title, channel, durationSec }));

// Who sings with the searched singer, whichever of them the AI named first.
function partners(singer: SingerName, s: Suggestion): string[] | undefined {
  const searched = new Set([singer.name, ...singer.aliases].map(normalizeArtist));
  const others = s.otherArtists ?? [];
  const isSearched = (name: string) => searched.has(normalizeArtist(name));
  const all = others.some(isSearched) ? [s.artist, ...others] : others;
  const found = all.filter((name) => !isSearched(name));
  return found.length ? found : undefined;
}

const count = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

export interface CuratorTools {
  ai: Curator;
  aiName: string;
  youtube: YouTubeData;
  searchesLeft: number;
  countSearch(): void;
}

// The review inbox and the runs that fill it. Every step is saved as it happens, so a run that
// stops (no searches left, the tab closed) can carry on without searching the same song twice.
export function useCurator(uid: string, library: LibraryData, apply: Apply) {
  const { settings, newId, now } = useStudioPorts();
  const store = `curatorInbox:${uid}`;
  const [inbox, setInbox] = useState<InboxItem[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = useRef<InboxItem[]>([]);
  const songs = useRef(library.songs);
  songs.current = library.songs;
  const stopped = useRef(false);

  const update = useCallback(
    (edit: (inbox: InboxItem[]) => InboxItem[]) => {
      items.current = edit(items.current);
      setInbox(items.current);
      void settings.set(store, JSON.stringify(items.current)).catch(() => setError('This browser would not save the inbox.'));
    },
    [settings, store],
  );

  useEffect(() => {
    let cancelled = false;
    stopped.current = false;
    void settings.get(store).then((stored) => {
      if (cancelled) return;
      items.current = dropStale(parseInbox(stored), now());
      setInbox(items.current);
    });
    return () => {
      cancelled = true;
      stopped.current = true; // leaving the tab stops a run after the step in hand
    };
  }, [settings, store, now]);

  const run = async (label: string, work: () => Promise<void>) => {
    stopped.current = false;
    setBusy(label);
    setError(null);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(null);
    }
  };

  // A note, with anything the AI has to add (such as that a lighter model answered).
  const say = (tools: CuratorTools, text: string) => setNote([text, tools.ai.takeNotice?.()].filter(Boolean).join(' '));

  const suggest = (tools: CuratorTools, prompt: string) =>
    run(`Asking ${tools.aiName} for songs…`, async () => {
      const tags = suggestTags(songs.current);
      const answer = await tools.ai.suggest({
        prompt,
        have: [...songs.current, ...items.current.map((i) => i.suggestion)].map(({ title, artist }) => ({ title, artist })),
        genres: tags.genres,
        languages: tags.languages,
      });
      const { fresh, known } = newSuggestions(songs.current, answer, items.current.map((i) => i.suggestion));
      update((inbox) => addToInbox(inbox, fresh, newId));
      say(
        tools,
        answer.length === 0
          ? `${tools.aiName} suggested nothing. Try saying it another way.`
          : `${count(fresh.length)} to look for.${known ? ` ${known} you already have were left out.` : ''}`,
      );
    });

  const findVideos = (tools: CuratorTools) =>
    run('Finding videos…', async () => {
      const waiting = toSearch(items.current);
      let left = tools.searchesLeft;
      let ai: Curator | null = tools.ai;
      let problem: string | null = null;
      let searched = 0;
      for (let at = 0; at < waiting.length && !problem && !stopped.current && left > 0; at += BATCH) {
        const batch: { key: string; song: Suggestion; candidates: YouTubeVideo[] }[] = [];
        for (const { key, suggestion } of waiting.slice(at, at + BATCH)) {
          if (stopped.current || left === 0) break;
          setBusy(`Finding videos… ${searched + 1} of ${waiting.length}`);
          try {
            const found = await tools.youtube.search(karaokeQuery(suggestion.artist, suggestion.title, suggestion.language));
            tools.countSearch();
            left -= 1;
            searched += 1;
            const candidates = usableCandidates(suggestion, found).slice(0, KEPT);
            const best = chooseVideo(suggestion, candidates, undefined);
            update((inbox) => foundInInbox(inbox, key, candidates, best?.id, now()));
            if (candidates.length) batch.push({ key, song: suggestion, candidates });
          } catch (e) {
            problem = describe(e);
            break;
          }
        }
        if (!ai || !batch.length) continue;
        try {
          const picks = await ai.pick(batch.map(({ song, candidates }) => ({ song, videos: facts(candidates) })));
          batch.forEach(({ key }, i) => update((inbox) => pickInInbox(inbox, key, picks[i])));
        } catch (e) {
          ai = null;
          setNote(`${describe(e)} The videos were chosen by their titles instead, so preview them with care.`);
        }
      }
      const notice = tools.ai.takeNotice?.();
      if (notice) setNote(notice);
      if (problem) setError(problem);
      else if (searched < waiting.length && left === 0) {
        setError('No searches left today. The rest are kept here: find their videos tomorrow.');
      }
    });

  // One search for a singer's karaoke videos; the AI says which song each one is.
  const singerSearch = (tools: CuratorTools, singer: SingerName) =>
    run('Searching for the singer’s songs…', async () => {
      const found = await tools.youtube.search(karaokeQuery(singer.name, '', singer.language), 50);
      tools.countSearch();
      const usable = found.filter((v) => videoProblem(v) === null);
      const identified = usable.length ? await tools.ai.identify(singer, facts(usable)) : [];
      const songsFound = new Map<string, Suggestion & { candidates: YouTubeVideo[] }>();
      for (const { index, suggestion } of identified) {
        const named = { ...suggestion, artist: singer.name, artistAliases: singer.aliases, otherArtists: partners(singer, suggestion) };
        const key = suggestionKey(named);
        const entry = songsFound.get(key) ?? { ...named, candidates: [] };
        entry.candidates.push(usable[index]!);
        songsFound.set(key, entry);
      }
      const { fresh, known } = newSuggestions(songs.current, [...songsFound.values()], items.current.map((i) => i.suggestion));
      const entries = fresh.map(({ candidates, ...suggestion }) => ({
        suggestion,
        candidates: candidates
          .sort((a, b) => (matchScore(suggestion, b) ?? -1) - (matchScore(suggestion, a) ?? -1))
          .slice(0, KEPT),
      }));
      update((inbox) => addFoundToInbox(inbox, entries, newId, now()));
      const by = librarySinger(songs.current, singer).name;
      say(tools, `Found ${count(entries.length)} by ${by}.${known ? ` ${known} you already have were left out.` : ''}`);
    });

  // Puts found songs into the draft library. Gives back why one was refused, or null.
  const approve = (keys: readonly string[]) => {
    let added = 0;
    let refused: string | null = null;
    for (const key of keys) {
      const item = items.current.find((i) => i.key === key);
      const video = item?.candidates.find((v) => v.id === item.videoId);
      if (!item || !video) continue;
      const s = item.suggestion;
      const known = singerProfile(songs.current, s.artist);
      const draft = {
        title: s.title,
        artist: s.artist,
        language: s.language,
        genres: s.genres,
        decade: s.decade,
        vocal: s.vocal ?? known.vocal,
        aliases: songAliases(s),
      };
      const problem = apply((l) => {
        // refreshedAt is when YouTube described the video, which may be days before approval.
        // A singer already in the library keeps the country they have there, whatever the AI says.
        // Read from `l`, so songs approved together agree with each other too.
        const country = singerProfile(l.songs, s.artist).country ?? s.country;
        const song = songFromVideo(video, { ...draft, country }, now(), suggestTags(l.songs), 'ai');
        return addSong(l, { ...song, refreshedAt: item.foundAt ?? song.refreshedAt }, s.artistAliases, s.otherArtists);
      });
      if (problem) refused = `${s.title}: ${problem}`;
      else {
        added += 1;
        update((inbox) => inbox.map((i) => (i.key === key ? { ...i, status: 'added' } : i)));
      }
    }
    setError(refused);
    setNote(added ? `Added ${count(added)}. Publish to share with guests.` : null);
    return refused;
  };

  return {
    inbox, busy, note, error, update, suggest, findVideos, singerSearch, approve,
    stop: () => {
      stopped.current = true;
    },
    lookUpSinger: async (tools: CuratorTools, typed: string): Promise<SingerName | null> => {
      let singer: SingerName | null = null;
      await run(`Asking ${tools.aiName} who that is…`, async () => {
        singer = await tools.ai.singer(typed);
        setNote(tools.ai.takeNotice?.() ?? null);
      });
      return singer;
    },
  };
}
