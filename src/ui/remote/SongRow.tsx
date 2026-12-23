import type { Song } from '../../core/model';

export const minutes = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

// YouTube's own preview picture for a video, loaded only when it scrolls into view.
export const thumbnailOf = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

export function SongRow({ song, added, onAdd, thumbnail = false }: { song: Song; added: boolean; onAdd: () => void; thumbnail?: boolean }) {
  return (
    <li>
      {thumbnail && <img className="thumb" src={thumbnailOf(song.id)} alt="" loading="lazy" decoding="async" width="96" height="54" />}
      <div>
        <strong>{song.title}</strong>
        <span className="muted">{song.artist} · {song.language} · {minutes(song.durationSec)}</span>
      </div>
      <button aria-label={added ? `${song.title} added` : `Add ${song.title}`} disabled={added} onClick={onAdd}>
        {added ? 'Added' : 'Add'}
      </button>
    </li>
  );
}
