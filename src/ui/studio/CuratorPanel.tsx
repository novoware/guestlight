import { useState } from 'react';
import { createPortal } from 'react-dom';
import { songAliases, type SingerName } from '../../core/curator';
import { chooseInInbox, editInInbox, markInInbox, removeFinished, toSearch, type InboxItem } from '../../core/inbox';
import type { LibraryData } from '../../core/libraryEdit';
import type { Apply } from './messages';
import { usePreview } from './Preview';
import { SongFields, type SongValues } from './SongFields';
import { useCurator, type CuratorTools } from './useCurator';
import { useAi } from './useAi';
import { useYouTube } from './useYouTube';

export function CuratorPanel({
  uid, library, apply, initialPrompt = '',
}: {
  uid: string;
  library: LibraryData;
  apply: Apply;
  initialPrompt?: string;
}) {
  const yt = useYouTube();
  const ai = useAi();
  const curator = useCurator(uid, library, apply);
  const preview = usePreview();
  const [prompt, setPrompt] = useState(initialPrompt);
  const [typed, setTyped] = useState('');
  const [singer, setSinger] = useState<SingerName | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  if (!yt.loaded || !ai.loaded || !curator.inbox) return <p className="muted">Loading…</p>;
  if (!yt.data || !ai.ai) {
    return <p role="status">To use the curator, add your YouTube API key and your {ai.name} API key on the Settings tab first.</p>;
  }
  const tools: CuratorTools = { ai: ai.ai, aiName: ai.name, youtube: yt.data, searchesLeft: yt.searchesLeft, countSearch: yt.countSearch };
  const { inbox, busy } = curator;
  const waiting = toSearch(inbox).length;

  // A song added to the draft and then discarded or deleted is offered again.
  const inLibrary = new Set(library.songs.map((s) => s.id));
  const statusOf = (item: InboxItem) => (item.status === 'added' && !inLibrary.has(item.videoId ?? '') ? 'found' : item.status);
  const ready = inbox.filter((i) => statusOf(i) === 'found');
  const chosen = ready.filter((i) => selected.has(i.key)).map((i) => i.key);

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    setSelected(next);
  };

  const videoOf = (item: InboxItem) => item.candidates.find((v) => v.id === item.videoId);
  const play = (item: InboxItem) => {
    const video = videoOf(item);
    if (video) preview.show({ videoId: video.id, title: item.suggestion.title, sub: [item.suggestion.artist, ...(item.suggestion.otherArtists ?? [])].join(' & ') });
  };
  // The song in the preview player, and the next one waiting to be reviewed after it.
  const at = inbox.findIndex((i) => preview.videoId !== null && i.videoId === preview.videoId);
  const current = inbox[at];
  const next = current && inbox.slice(at + 1).find((i) => statusOf(i) === 'found');

  return (
    <section className="curator">
      {current &&
        preview.actions &&
        createPortal(
          <>
            {statusOf(current) === 'found' ? (
              <>
                <button
                  className="primary"
                  onClick={() => {
                    if (!curator.approve([current.key]) && next) play(next);
                  }}
                >
                  Approve
                </button>
                <button
                  onClick={() => {
                    curator.update((i) => markInInbox(i, current.key, 'rejected'));
                    if (next) play(next);
                  }}
                >
                  Reject
                </button>
              </>
            ) : (
              <span>{LABELS[statusOf(current)]}</span>
            )}
            {next && <button onClick={() => play(next)}>Next</button>}
            {curator.error && <p role="alert">{curator.error}</p>}
          </>,
          preview.actions,
        )}
      <form
        className="finder-form"
        onSubmit={(e) => {
          e.preventDefault();
          void curator.suggest(tools, prompt.trim());
        }}
      >
        <label>
          What songs do you want?
          <input placeholder="20 OPM love-song duets" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </label>
        <button type="submit" disabled={busy !== null || !prompt.trim()}>Suggest songs</button>
      </form>

      <form
        className="finder-form"
        onSubmit={(e) => {
          e.preventDefault();
          setSinger(null);
          void curator.lookUpSinger(tools, typed.trim()).then(setSinger);
        }}
      >
        <label>
          Or songs by a singer
          <input placeholder="Eason Chan or 陳奕迅" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        <button type="submit" disabled={busy !== null || !typed.trim()}>Look up singer</button>
      </form>
      {singer && (
        <div className="row" data-testid="singer-check">
          <p>
            Search for <strong>{singer.name}</strong>
            {singer.aliases.length > 0 && ` (${singer.aliases.join(', ')})`}? This uses 1 search.
          </p>
          <button
            className="primary"
            disabled={busy !== null || yt.searchesLeft === 0}
            onClick={() => {
              setSinger(null);
              void curator.singerSearch(tools, singer);
            }}
          >
            Search
          </button>
          <button onClick={() => setSinger(null)}>Cancel</button>
        </div>
      )}

      <p className="muted" data-testid="searches-left">{yt.searchesLeft} of {yt.dailySearches} searches left today.</p>
      {busy && (
        <div className="row">
          <p role="status">{busy}</p>
          <button onClick={curator.stop}>Stop</button>
        </div>
      )}
      {curator.note && <p role="status" data-testid="curator-note">{curator.note}</p>}
      {curator.error && <p role="alert">{curator.error}</p>}

      <h2>Review inbox</h2>
      {inbox.length === 0 && <p className="muted">Nothing to review. Nothing reaches guests until you approve it and publish.</p>}
      {waiting > 0 && (
        <div className="row">
          <button className="primary" disabled={busy !== null || yt.searchesLeft === 0} onClick={() => void curator.findVideos(tools)}>
            Find videos for {waiting} {waiting === 1 ? 'song' : 'songs'}
          </button>
          <p className="muted">
            One search each{waiting > yt.searchesLeft ? `: only ${yt.searchesLeft} can be done today` : ''}.
          </p>
        </div>
      )}
      {inbox.length > 0 && (
        <div className="row">
          <button disabled={ready.length === 0} onClick={() => setSelected(new Set(ready.map((i) => i.key)))}>Select all found</button>
          <button
            className="primary"
            disabled={chosen.length === 0}
            onClick={() => {
              curator.approve(chosen);
              setSelected(new Set());
            }}
          >
            Approve selected ({chosen.length})
          </button>
          <button
            disabled={chosen.length === 0}
            onClick={() => {
              curator.update((i) => chosen.reduce((all, key) => markInInbox(all, key, 'rejected'), i));
              setSelected(new Set());
            }}
          >
            Reject selected
          </button>
          <button onClick={() => curator.update(removeFinished)}>Clear finished</button>
        </div>
      )}
      <ul className="finder-results">
        {inbox.map((item) => (
          <InboxRow
            key={item.key}
            item={item}
            status={statusOf(item)}
            library={library}
            selected={selected.has(item.key)}
            onSelect={(on) => toggle(item.key, on)}
            curator={curator}
            onPlay={play}
          />
        ))}
      </ul>
    </section>
  );
}

const LABELS = { waiting: 'Not searched yet', found: '', 'not-found': 'No matching video found', added: 'Added', rejected: 'Rejected' };

function InboxRow({
  item, status, library, selected, onSelect, curator, onPlay,
}: {
  item: InboxItem;
  status: InboxItem['status'];
  library: LibraryData;
  selected: boolean;
  onSelect: (on: boolean) => void;
  curator: ReturnType<typeof useCurator>;
  onPlay: (item: InboxItem) => void;
}) {
  const preview = usePreview();
  const [editing, setEditing] = useState<SongValues | null>(null);
  const s = item.suggestion;
  const video = item.candidates.find((v) => v.id === item.videoId);
  const open = status !== 'added' && status !== 'rejected';
  const also = songAliases(s);
  const singers = [s.artist, ...(s.otherArtists ?? [])].join(' & ');

  return (
    <li data-testid="inbox-item" className={video && preview.videoId === video.id ? 'previewing' : undefined}>
      {status === 'found' && (
        <input type="checkbox" aria-label={`Select ${s.title}`} checked={selected} onChange={(e) => onSelect(e.target.checked)} />
      )}
      {video && <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" width={120} height={68} loading="lazy" />}
      <div className="song-main">
        <h3>{s.title}</h3>
        <p className="muted">{[singers, s.language, s.decade, ...s.genres].filter(Boolean).join(' · ')}</p>
        {also.length > 0 && <p className="muted">Also: {also.join(', ')}</p>}
        {video && <p className="muted">{video.title} — {video.channel}</p>}
        {LABELS[status] && <p>{LABELS[status]}</p>}
        {open && item.candidates.length > (video ? 1 : 0) && (
          <label>
            Video
            <select
              aria-label={`Video for ${s.title}`}
              value={item.videoId ?? ''}
              onChange={(e) => {
                const videoId = e.target.value;
                curator.update((i) => chooseInInbox(i, item.key, videoId));
                // Keep the preview on this song when its video is swapped.
                if (video && preview.videoId === video.id) onPlay({ ...item, videoId });
              }}
            >
              {!video && <option value="">Choose one…</option>}
              {item.candidates.map((v) => <option key={v.id} value={v.id}>{v.title} ({v.channel})</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        {video && <button aria-label={`Preview ${s.title}`} onClick={() => onPlay(item)}>Preview</button>}
        {open && (
          <>
            {status === 'found' && (
              <button className="primary" aria-label={`Approve ${s.title}`} onClick={() => curator.approve([item.key])}>Approve</button>
            )}
            {status === 'not-found' && (
              <button aria-label={`Search again for ${s.title}`} onClick={() => curator.update((i) => markInInbox(i, item.key, 'waiting'))}>
                Search again
              </button>
            )}
            <button
              aria-label={`Edit ${s.title}`}
              onClick={() =>
                setEditing({
                  title: s.title, artist: s.artist, more: s.otherArtists ?? [], language: s.language, country: s.country ?? '',
                  genres: s.genres, decade: s.decade ?? '', vocal: s.vocal ?? '',
                })
              }
            >
              Edit
            </button>
            <button aria-label={`Reject ${s.title}`} onClick={() => curator.update((i) => markInInbox(i, item.key, 'rejected'))}>Reject</button>
          </>
        )}
        {status === 'rejected' && (
          <button
            aria-label={`Restore ${s.title}`}
            onClick={() => curator.update((i) => markInInbox(i, item.key, video ? 'found' : item.candidates.length ? 'not-found' : 'waiting'))}
          >
            Restore
          </button>
        )}
      </div>
      {editing && (
        <form
          className="edit-form"
          aria-label={`Edit ${s.title}`}
          onSubmit={(e) => {
            e.preventDefault();
            const { vocal, more = [], ...values } = editing;
            const otherArtists = more.filter((n) => n.trim());
            curator.update((i) => editInInbox(i, item.key, { ...values, otherArtists, vocal: vocal || undefined }));
            setEditing(null);
          }}
        >
          <SongFields library={library} values={editing} onChange={setEditing} />
          <div className="row">
            <button className="primary" type="submit">Save</button>
            <button type="button" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}
