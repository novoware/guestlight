import { useState } from 'react';
import { describeItem } from '../../core/library';
import { linksAllowed, maxLinkSec } from '../../core/linkSongs';
import type { Room, Song } from '../../core/model';
import { ConfirmButton } from '../Confirm';
import type { RefreshOutcome } from '../hooks/stores';
import { AVATARS, MAX_NAME, saveProfile } from './profile';
import type { RoomActions } from './useRoomActions';

const LINK_LENGTHS = [180, 300, 600, 900, 1200]; // 3 to 20 minutes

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
      {isHost && (
        <fieldset className="link-settings">
          <legend>Songs by link (host)</legend>
          <label>
            <input
              type="checkbox"
              checked={linksAllowed(room.settings)}
              onChange={(e) => void actions.changeSettings({ allowLinks: e.target.checked })}
            />
            Let guests add songs by pasting a YouTube link
          </label>
          <label>
            Longest song from a link
            <select
              value={maxLinkSec(room.settings)}
              disabled={!linksAllowed(room.settings)}
              onChange={(e) => void actions.changeSettings({ maxLinkSec: Number(e.target.value) })}
            >
              {LINK_LENGTHS.map((sec) => <option key={sec} value={sec}>{sec / 60} minutes</option>)}
              {!LINK_LENGTHS.includes(maxLinkSec(room.settings)) && <option value={maxLinkSec(room.settings)}>{Math.round(maxLinkSec(room.settings) / 60)} minutes</option>}
            </select>
          </label>
          <p className="muted">A longer video is skipped as soon as the TV sees how long it is.</p>
        </fieldset>
      )}

      {isHost && (
        <fieldset className="screen-settings">
          <legend>TV screen (host)</legend>
          <label>
            <input
              type="checkbox"
              checked={room.settings.videoQr === true}
              onChange={(e) => void actions.changeSettings({ videoQr: e.target.checked })}
            />
            Show the join QR code on the video in full screen
          </label>
          <p className="muted">It joins the small box in the corner, so latecomers can scan without stopping the song.</p>
        </fieldset>
      )}

      {isHost && <Guests room={room} actions={actions} />}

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

// Everyone who has joined, for the host to remove a troublemaker or let them back.
function Guests({ room, actions }: { room: Room; actions: RoomActions }) {
  const guests = Object.entries(room.singers).filter(([id]) => id !== room.hostUid && !room.banned.includes(id));
  const name = (id: string) => room.singers[id]?.name ?? 'Someone';
  return (
    <fieldset className="guests">
      <legend>Guests (host)</legend>
      {guests.length === 0 && <p className="muted">No guests yet.</p>}
      <ul className="songs">
        {guests.map(([id, singer]) => (
          <li key={id}>
            <strong>{singer.avatar} {singer.name}</strong>
            <ConfirmButton label={`Remove ${singer.name}`} confirmLabel={`Yes, remove ${singer.name}`} onConfirm={() => void actions.ban(id)} />
          </li>
        ))}
        {room.banned.map((id) => (
          <li key={id}>
            <span className="muted">{name(id)} (removed)</span>
            <button onClick={() => void actions.unban(id)}>Let {name(id)} back in</button>
          </li>
        ))}
      </ul>
      <p className="muted">Removing someone takes their waiting songs off the list. The song playing now finishes.</p>
    </fieldset>
  );
}

const count = (n: number, what: string) => `${n} ${n === 1 ? 'song' : 'songs'} ${what}`;

function describeRefresh(outcome: RefreshOutcome): string {
  if (!outcome.ok) return "Couldn't refresh. Check your connection and try again.";
  if (outcome.added === 0 && outcome.removed === 0) return 'Songs are up to date.';
  return [outcome.added && count(outcome.added, 'added'), outcome.removed && count(outcome.removed, 'removed')].filter(Boolean).join(', ') + '.';
}
