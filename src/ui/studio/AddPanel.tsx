import { useMemo, useState } from 'react';
import { addSong, type LibraryData } from '../../core/libraryEdit';
import { suggestTags } from '../../core/taxonomy';
import { draftFromVideo, songFromVideo, type YouTubeVideo } from '../../core/youtubeVideo';
import type { Apply } from './messages';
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

function AddForm({
  video, library, apply, onDone, onCancel,
}: {
  video: YouTubeVideo;
  library: LibraryData;
  apply: Apply;
  onDone: (title: string) => void;
  onCancel: () => void;
}) {
  const { now } = useStudioPorts();
  const guess = useMemo(() => draftFromVideo(video), [video]);
  const tags = useMemo(() => suggestTags(library.songs), [library.songs]);
  const [title, setTitle] = useState(guess.title);
  const [artist, setArtist] = useState(guess.artist);
  const [language, setLanguage] = useState(guess.language);
  const [genres, setGenres] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const draft = { title, artist, language, genres: genres.split(',') };
    const problem = apply((l) => addSong(l, songFromVideo(video, draft, now(), suggestTags(l.songs))));
    if (problem) setError(problem);
    else onDone(title.trim());
  };

  return (
    <form className="edit-form" onSubmit={submit} aria-label={`Add ${video.title}`}>
      <datalist id="add-genres">{tags.genres.map((g) => <option key={g} value={g} />)}</datalist>
      <datalist id="add-languages">{tags.languages.map((l) => <option key={l} value={l} />)}</datalist>
      <p className="muted">Adding “{video.title}” from {video.channel}. Check the details, then add it.</p>
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Singer<input value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
      <label>Language<input list="add-languages" value={language} onChange={(e) => setLanguage(e.target.value)} /></label>
      <label>Genres, separated by commas<input list="add-genres" value={genres} onChange={(e) => setGenres(e.target.value)} /></label>
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button className="primary" type="submit">Add to library</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
