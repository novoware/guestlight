import { useEffect, useMemo, useRef, useState } from 'react';
import { setSingerPhoto, type LibraryData } from '../../core/libraryEdit';
import { photoSearches, rankPhotoPages, singersWithoutPhoto, type PhotoPage, type Singer } from '../../core/singerPhoto';
import type { Apply } from './messages';
import { useStudioPorts } from './studioPorts';

interface Card {
  singer: Singer;
  pages: PhotoPage[];
  at: number; // which page is shown
}

// Singers' headshots, found on Wikipedia when the host asks and saved only when they say so.
// Nothing is looked up while songs are being added.
export function SingerPhotos({ uid, library, apply }: { uid: string; library: LibraryData; apply: Apply }) {
  const { photos, settings } = useStudioPorts();
  const store = `photoSkipped:${uid}`;
  const [skipped, setSkipped] = useState<ReadonlySet<string> | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = useRef(false);

  useEffect(() => {
    let cancelled = false;
    left.current = false;
    void settings.get(store).then((stored) => {
      if (cancelled) return;
      let keys: unknown = [];
      try {
        keys = JSON.parse(stored ?? '[]');
      } catch {
        // damaged: nothing was skipped
      }
      setSkipped(new Set(Array.isArray(keys) ? keys.map(String) : []));
    });
    return () => {
      cancelled = true;
      left.current = true;
    };
  }, [settings, store]);

  const missing = useMemo(() => singersWithoutPhoto(library.songs), [library.songs]);
  // Every singer, for changing a photo: the same grouping, with photos ignored.
  const everyone = useMemo(
    () => singersWithoutPhoto(library.songs.map(({ artistImage: _image, ...song }) => song)),
    [library.songs],
  );
  if (!skipped) return null;

  const toAsk = missing.filter((s) => !skipped.has(s.key) && !cards.some((c) => c.singer.key === s.key));

  const lookUp = async (singers: readonly Singer[]) => {
    setError(null);
    try {
      for (const [i, singer] of singers.entries()) {
        if (left.current) break;
        setBusy(`Looking on Wikipedia… ${i + 1} of ${singers.length}`);
        const found: PhotoPage[] = [];
        for (const { wiki, query } of photoSearches(singer)) found.push(...(await photos.search(wiki, query)));
        const card = { singer, pages: rankPhotoPages(singer, found), at: 0 };
        setCards((all) => [...all.filter((c) => c.singer.key !== singer.key), card]);
      }
    } catch {
      setError('Could not reach Wikipedia. Wait a minute, then try again: the singers already found are kept.');
    } finally {
      setBusy(null);
    }
  };

  const drop = (key: string) => setCards((all) => all.filter((c) => c.singer.key !== key));

  const save = (key: string, address: string) => {
    const problem = apply((l) => setSingerPhoto(l, key, address));
    setError(problem);
    if (!problem) drop(key);
  };

  const skip = (key: string) => {
    const next = new Set(skipped).add(key);
    setSkipped(next);
    drop(key);
    void settings.set(store, JSON.stringify([...next])).catch(() => setError('This browser would not remember that.'));
  };

  const shown = cards.filter((c) => c.pages[c.at]);

  return (
    <section className="singer-photos">
      <h2>Singer photos</h2>
      <p className="muted">
        {missing.length === 0 ? 'Every singer has a photo.' : `${missing.length} without a photo.`} Nothing is saved until you
        confirm it, and guests see it after you publish.
      </p>
      <div className="row">
        {toAsk.length > 0 && (
          <button className="primary" disabled={busy !== null} onClick={() => void lookUp(toAsk)}>
            Find photos for {toAsk.length} {toAsk.length === 1 ? 'singer' : 'singers'}
          </button>
        )}
        {shown.length > 1 && (
          <button disabled={busy !== null} onClick={() => shown.forEach((c) => save(c.singer.key, c.pages[c.at]!.imageUrl!))}>
            Use all {shown.length} photos shown
          </button>
        )}
      </div>
      <label>
        Add or change one singer’s photo
        <select
          value=""
          disabled={busy !== null}
          onChange={(e) => {
            const singer = everyone.find((s) => s.key === e.target.value);
            if (singer) void lookUp([singer]);
          }}
        >
          <option value="">Choose a singer…</option>
          {everyone.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </select>
      </label>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}

      <ul>
        {cards.map((card) => (
          <li key={card.singer.key}>
            <PhotoCard
              card={card}
              onNext={() => setCards((all) => all.map((c) => (c === card ? { ...c, at: c.at + 1 } : c)))}
              onUse={(address) => save(card.singer.key, address)}
              onSkip={() => skip(card.singer.key)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function PhotoCard({
  card, onNext, onUse, onSkip,
}: {
  card: Card;
  onNext: () => void;
  onUse: (address: string) => void;
  onSkip: () => void;
}) {
  const [address, setAddress] = useState('');
  const page = card.pages[card.at];
  return (
    <div role="group" aria-label={`Photo of ${card.singer.name}`} className="photo-card">
      {page && <img src={page.imageUrl} alt={`From the page ${page.title}`} width={110} height={110} />}
      <div className="song-main">
        <h3>{card.singer.name}</h3>
        {page ? (
          <>
            <p><a href={page.pageUrl} target="_blank" rel="noreferrer">{page.title}</a></p>
            <p className="muted">{page.description || 'No description'}</p>
          </>
        ) : (
          <p className="muted">No photo found. Paste an image address, or skip.</p>
        )}
        <div className="row">
          {page && <button className="primary" onClick={() => onUse(page.imageUrl!)}>Use this photo</button>}
          {page && <button onClick={onNext}>Not this one</button>}
          <button onClick={onSkip}>Skip</button>
        </div>
        {!page && (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              onUse(address);
            }}
          >
            <input aria-label="Image address" placeholder="https://…" value={address} onChange={(e) => setAddress(e.target.value)} />
            <button type="submit" disabled={!address.trim()}>Use this address</button>
          </form>
        )}
      </div>
    </div>
  );
}
