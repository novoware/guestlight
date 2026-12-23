import { useState } from 'react';
import { describeItem } from '../../core/library';
import type { Room, Song } from '../../core/model';
import { AVATARS, MAX_NAME, saveProfile } from './profile';
import type { RoomActions } from './useRoomActions';

export function MeTab({
  room, songs, uid, isHost, actions,
}: {
  room: Room;
  songs: ReadonlyMap<string, Song>;
  uid: string;
  isHost: boolean;
  actions: RoomActions;
}) {
  const me = room.singers[uid]!;
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState(me.avatar);
  const [saved, setSaved] = useState(false);
  const mine = room.queue.filter((i) => i.singerUid === uid);
  const playingId = room.now ? room.queue[0]?.id : undefined;

  const save = async () => {
    const profile = { name: name.trim(), avatar };
    if (await actions.updateProfile(uid, profile)) {
      saveProfile(profile);
      setSaved(true);
    }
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
