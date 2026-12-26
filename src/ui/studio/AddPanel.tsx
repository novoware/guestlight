import { useEffect, useRef, useState } from 'react';
import { addSong, type LibraryData } from '../../core/libraryEdit';
import { singerProfile } from '../../core/library';
import { canonicalTag, suggestTags } from '../../core/taxonomy';
import { draftFromVideo, songFromVideo, type YouTubeVideo } from '../../core/youtubeVideo';
import type { Apply } from './messages';
import { knownSinger, SongFields, type SongValues } from './SongFields';
import { useStudioPorts } from './studioPorts';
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
      language: canonicalTag(guess.language, tags.languages),
      // A singer already in the library brings their country and voice along.
      country: known.country ?? '',
      genres: [],
      decade: '',
      vocal: known.vocal ?? '',
    };
  });
  const [error, setError] = useState<string | null>(null);
  // The form opens above the results, which may be far from where Add was pressed.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Braces matter: what scrollIntoView returns must not be taken for a cleanup function.
    form.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const draft = { ...values, vocal: values.vocal || undefined };
    const problem = apply((l) => addSong(l, songFromVideo(video, draft, now(), suggestTags(l.songs))));
    if (problem) setError(problem);
    else onDone(values.title.trim());
  };

  return (
    <form ref={form} className="edit-form add-form" onSubmit={submit} aria-label={`Add ${video.title}`}>
      <p className="muted">Adding “{video.title}” from {video.channel}. Check the details, then add it.</p>
      <SongFields library={library} values={values} onChange={setValues} />
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button className="primary" type="submit">Add to library</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
