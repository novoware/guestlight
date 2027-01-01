import { useEffect, useRef, useState } from 'react';
import { librarySinger, songAliases } from '../../core/curator';
import { addSong, updateSong, type LibraryData } from '../../core/libraryEdit';
import { singerProfile } from '../../core/library';
import { canonicalTag, canonicalTags, suggestTags } from '../../core/taxonomy';
import { draftFromVideo, songFromVideo, type YouTubeVideo } from '../../core/youtubeVideo';
import type { Apply } from './messages';
import { knownSinger, SongFields, type SongValues } from './SongFields';
import { useStudioPorts } from './studioPorts';
import { SparkleIcon } from './icons';
import { useAi } from './useAi';
import { VideoFinder } from './VideoFinder';

export function AddPanel({ library, apply }: { library: LibraryData; apply: Apply }) {
  const [picked, setPicked] = useState<YouTubeVideo | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  return (
    <section>
      {added && <p role="status" data-testid="add-status">{added}</p>}
      {picked && (
        <AddForm
          key={picked.id}
          video={picked}
          library={library}
          apply={apply}
          onDone={(title) => {
            setPicked(null);
            setAdded(`Added “${title}”. Publish to share it with guests.`);
          }}
          onCancel={() => setPicked(null)}
        />
      )}
      <VideoFinder
        library={library}
        pickLabel="Add"
        onPick={(video) => {
          setAdded(null);
          setPicked(video);
        }}
      />
    </section>
  );
}

export function AddForm({
  video, library, apply, onDone, onCancel,
}: {
  video: YouTubeVideo;
  library: LibraryData;
  apply: Apply;
  onDone: (title: string) => void;
  onCancel: () => void;
}) {
  const { now } = useStudioPorts();
  const [values, setValues] = useState<SongValues>(() => {
    const guess = draftFromVideo(video);
    const tags = suggestTags(library.songs);
    const artist = knownSinger(library, guess.artist);
    const known = singerProfile(library.songs, artist);
    return {
      title: guess.title,
      artist,
      more: [],
      language: canonicalTag(guess.language, tags.languages),
      // A singer already in the library brings their country and voice along.
      country: known.country ?? '',
      genres: [],
      decade: '',
      vocal: known.vocal ?? '',
    };
  });
  const [error, setError] = useState<string | null>(null);
  const ai = useAi();
  const [aliases, setAliases] = useState<string[]>([]); // other names, so guests find it by either
  const [singerNames, setSingerNames] = useState<string[]>([]); // saved on the singer
  const [filling, setFilling] = useState(false);
  const [filled, setFilled] = useState<string | null>(null);

  // Asks the AI which song this video is. It only fills the form: the host still checks and adds.
  const fillIn = async () => {
    if (!ai.ai) return;
    setFilling(true);
    setError(null);
    setFilled(null);
    try {
      const s = await ai.ai.describe({ title: video.title, channel: video.channel, durationSec: video.durationSec });
      if (!s) {
        setError(`${ai.name} could not tell which song this is. Fill in the details yourself.`);
        return;
      }
      const singer = librarySinger(library.songs, { name: s.artist, aliases: s.artistAliases ?? [] });
      const known = singerProfile(library.songs, singer.name);
      const tags = suggestTags(library.songs);
      setValues((v) => ({
        ...v,
        title: s.title,
        artist: singer.name,
        language: canonicalTag(s.language, tags.languages) || v.language,
        // The library's country for a singer wins over the AI's.
        country: known.country ?? s.country ?? v.country,
        genres: s.genres.length ? canonicalTags(s.genres, tags.genres) : v.genres,
        decade: s.decade ?? v.decade,
        vocal: s.vocal ?? known.vocal ?? v.vocal,
      }));
      setAliases(songAliases({ ...s, artist: singer.name, artistAliases: singer.aliases }));
      setSingerNames(singer.aliases);
      setFilled(ai.ai.takeNotice?.() ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : `Something went wrong talking to ${ai.name}.`);
    } finally {
      setFilling(false);
    }
  };
  // The form opens above the results, which may be far from where Add was pressed.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Braces matter: what scrollIntoView returns must not be taken for a cleanup function.
    form.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const { more = [], ...details } = values;
    const draft = { ...details, vocal: values.vocal || undefined, aliases };
    const others = more.filter((n) => n.trim());
    const problem = apply((l) => {
      const added = addSong(l, songFromVideo(video, draft, now(), suggestTags(l.songs)), singerNames);
      if (!added.ok || others.length === 0) return added;
      return updateSong(added.library, video.id, { artists: [values.artist, ...others] });
    });
    if (problem) setError(problem);
    else onDone(values.title.trim());
  };

  return (
    <form ref={form} className="edit-form add-form" onSubmit={submit} aria-label={`Add ${video.title}`}>
      <p className="muted">Adding “{video.title}” from {video.channel}. Check the details, then add it.</p>
      {ai.loaded &&
        (ai.ai ? (
          <div className="row">
            <button type="button" className="with-icon" disabled={filling} onClick={() => void fillIn()}>
              <SparkleIcon />
              {filling ? `Asking ${ai.name}…` : 'Fill in with AI'}
            </button>
          </div>
        ) : (
          <p className="muted">To fill these in automatically, add an AI key on the Settings tab.</p>
        ))}
      {filled !== null && (
        <>
          <p role="status" data-testid="ai-filled">
            Filled in by {ai.name}. Check it before adding. {filled}
            {aliases.length > 0 && ` Guests can also find it as: ${aliases.join(', ')}.`}
          </p>
          {aliases.length > 0 && (
            <div className="row">
              <button type="button" onClick={() => { setAliases([]); setSingerNames([]); }}>Remove the other names</button>
            </div>
          )}
        </>
      )}
      <fieldset className="plain" disabled={filling}>
        <SongFields library={library} values={values} onChange={setValues} />
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={filling}>Add to library</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
