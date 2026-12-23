import { useState } from 'react';
import { describeItem } from '../../core/library';
import type { Room, Song } from '../../core/model';
import type { RefreshOutcome } from '../hooks/stores';
import { AVATARS, MAX_NAME, saveProfile } from './profile';
import type { RoomActions } from './useRoomActions';

export function MeTab({
  room, songs, uid, isHost, actions, onRefreshSongs,
}: {
  room: Room;
  songs: ReadonlyMap<string, Song>;
  uid: string;
  isHost: boolean;
  actions: RoomActions;
  onRefreshSongs: () => Promise<RefreshOutcome>;
}) {
  const me = room.singers[uid]!;
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState(me.avatar);
  const [saved, setSaved] = useState(false);
  const [refresh, setRefresh] = useState<string | null>(null); // what to tell the guest about Refresh songs
  const refreshing = refresh === 'Refreshing…';
  const mine = room.queue.filter((i) => i.singerUid === uid);
  const playingId = room.now ? room.queue[0]?.id : undefined;

  const save = async () => {
    const profile = { name: name.trim(), avatar };
    if (await actions.updateProfile(uid, profile)) {
      saveProfile(profile);
      setSaved(true);
    }
  };

  const refreshSongs = async () => {
    setRefresh('Refreshing…');
    setRefresh(describeRefresh(await onRefreshSongs()));
  };

  return (
    <section>
      <label>
        Your name
        <input value={name} maxLength={MAX_NAME} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
      </label>
      <div className="avatars" role="group" aria-label="Icon">
        {AVATARS.map((a) => (
          <button key={a} aria-pressed={avatar === a} aria-label={`Icon ${a}`} onClick={() => { setAvatar(a); setSaved(false); }}>{a}</button>
        ))}
      </div>
      <button className="primary" disabled={name.trim() === ''} onClick={() => void save()}>Save</button>
      {saved && <p role="status">Saved.</p>}

      {isHost && (
        <fieldset className="turn-order">
          <legend>Turn order (host)</legend>
          <label>
            <input
              type="radio"
              name="rotation"
              checked={room.settings.rotation === 'fifo'}
              onChange={() => void actions.changeSettings({ rotation: 'fifo' })}
            />
            First come, first served
          </label>
          <label>
            <input
              type="radio"
              name="rotation"
              checked={room.settings.rotation === 'round-robin'}
              onChange={() => void actions.changeSettings({ rotation: 'round-robin' })}
            />
            Fair turns (round robin)
          </label>
          <p className="muted">Applies to songs added from now on. The list as it is stays as it is.</p>
        </fieldset>
      )}

      <h2>Songs</h2>
      <p className="muted">Tap if the host has added songs since you joined.</p>
      <button disabled={refreshing} onClick={() => void refreshSongs()}>Refresh songs</button>
      {refresh && <p role="status" data-testid="refresh-status">{refresh}</p>}

      <h2>My songs</h2>
      <p className="muted">{mine.length} of {room.settings.maxPerGuest} in the list</p>
      {mine.length === 0 ? (
        <p className="muted">You have no songs in the list.</p>
      ) : (
        <ul className="songs">
          {mine.map((item) => {
            const title = describeItem(item, songs).title;
            return (
              <li key={item.id}>
                <strong>{title}</strong>
                {item.id !== playingId && <button aria-label={`Remove ${title} from my songs`} onClick={() => void actions.remove(item.id)}>Remove</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const count = (n: number, what: string) => `${n} ${n === 1 ? 'song' : 'songs'} ${what}`;

function describeRefresh(outcome: RefreshOutcome): string {
  if (!outcome.ok) return "Couldn't refresh. Check your connection and try again.";
  if (outcome.added === 0 && outcome.removed === 0) return 'Songs are up to date.';
  return [outcome.added && count(outcome.added, 'added'), outcome.removed && count(outcome.removed, 'removed')].filter(Boolean).join(', ') + '.';
}
