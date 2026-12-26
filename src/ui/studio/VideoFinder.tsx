import { useState } from 'react';
import { findExisting } from '../../core/library';
import type { LibraryData } from '../../core/libraryEdit';
import { describeLinkFailure, parseYouTubeLink } from '../../core/links';
import { describeProblem, draftFromVideo, looksLikeKaraoke, videoProblem, type YouTubeVideo } from '../../core/youtubeVideo';
import { PreviewAction, usePreview } from './Preview';
import { describeYouTubeError, useYouTube } from './useYouTube';

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

interface Results {
  videos: YouTubeVideo[];
  hidden: number; // search results left out because they cannot be used
}

// Finds a video to use: paste a link, or search YouTube. Every video shown has been looked up
// with videos.list, and the ones that cannot be used say why (links) or are left out (searches).
export function VideoFinder({
  library, ignoreId, initialQuery = '', pickLabel, onPick,
}: {
  library: LibraryData;
  ignoreId?: string; // a song being replaced does not count as a duplicate of its replacement
  initialQuery?: string;
  pickLabel: string;
  onPick: (video: YouTubeVideo) => void;
}) {
  const yt = useYouTube();
  const preview = usePreview();
  const [link, setLink] = useState('');
  const [query, setQuery] = useState(initialQuery);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Results | null>(null);

  if (!yt.loaded) return <p className="muted">Loading…</p>;
  if (!yt.data) {
    return <p role="status">To look up videos, add your YouTube API key on the Settings tab first.</p>;
  }
  const data = yt.data;

  const guard = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describeYouTubeError(e));
    } finally {
      setBusy(false);
    }
  };

  const lookUp = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeLink(link);
    if (!parsed.ok) {
      setError(describeLinkFailure(parsed.reason));
      return;
    }
    void guard(async () => {
      const [video] = await data.videos([parsed.videoId]);
      if (!video) {
        setResults(null);
        setError('YouTube has no video with that link. It may have been removed.');
        return;
      }
      setResults({ videos: [video], hidden: 0 });
    });
  };

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    void guard(async () => {
      const found = await data.search(query.trim());
      yt.countSearch();
      const usable = found.filter((v) => videoProblem(v) === null);
      setResults({ videos: usable, hidden: found.length - usable.length });
    });
  };

  const duplicateOf = (video: YouTubeVideo) => {
    const draft = draftFromVideo(video);
    return findExisting(library.songs.filter((s) => s.id !== ignoreId), { id: video.id, title: draft.title, artist: draft.artist });
  };

  return (
    <div className="finder">
      <form onSubmit={lookUp} className="finder-form">
        <label>
          Paste a YouTube link
          <input aria-label="YouTube link" placeholder="https://youtu.be/…" value={link} onChange={(e) => setLink(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>Look up</button>
      </form>

      <form onSubmit={search} className="finder-form">
        <label>
          Or search YouTube
          <input aria-label="Search YouTube" placeholder="Song, singer, karaoke…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="submit" disabled={busy || !query.trim() || yt.searchesLeft === 0}>Search</button>
      </form>
      <p className="muted" data-testid="searches-left">
        {yt.searchesLeft === 0
          ? 'No searches left today. Pasting a link still works.'
          : `${yt.searchesLeft} of ${yt.dailySearches} searches left today.`}
      </p>

      {busy && <p role="status">Asking YouTube…</p>}
      {error && <p role="alert">{error}</p>}

      {results && (
        <>
          {results.videos.length === 0 && <p className="muted">No usable videos found.</p>}
          <ul className="finder-results">
            {results.videos.map((video) => {
              const problem = videoProblem(video);
              const existing = duplicateOf(video);
              return (
                <li key={video.id} className={preview.videoId === video.id ? 'previewing' : undefined}>
                  <PreviewAction videoId={video.id}>
                    {existing ? (
                      <span>Already in your library</span>
                    ) : (
                      <button className="primary" disabled={problem !== null} onClick={() => onPick(video)}>
                        {pickLabel === 'Add' ? 'Add' : 'Use this video'}
                      </button>
                    )}
                  </PreviewAction>
                  <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" width={120} height={68} loading="lazy" />
                  <div className="song-main">
                    <h3>{video.title}</h3>
                    <p className="muted">{video.channel} · {clock(video.durationSec)}</p>
                    {problem && <p role="alert">{describeProblem(problem)}</p>}
                    {!problem && !looksLikeKaraoke(video.title) && (
                      <p className="muted">This may not be a karaoke version. Preview it first.</p>
                    )}
                    {existing && <p className="muted">Already in your library as {existing.title} by {existing.artist}.</p>}
                  </div>
                  <div className="row">
                    <button aria-label={`Preview ${video.title}`} onClick={() => preview.show({ videoId: video.id, title: video.title, sub: video.channel })}>Preview</button>
                    <button aria-label={`${pickLabel} ${video.title}`} className="primary" disabled={problem !== null || existing !== undefined} onClick={() => onPick(video)}>
                      {pickLabel}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {results.hidden > 0 && (
            <p className="muted">
              {results.hidden} {results.hidden === 1 ? 'result was' : 'results were'} left out because they cannot be used here.
            </p>
          )}
        </>
      )}
    </div>
  );
}
