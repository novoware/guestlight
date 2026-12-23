import { useState } from 'react';
import { etaLabel, itemTimings, ordinal, placeInLine } from '../../core/eta';
import { describeItem } from '../../core/library';
import type { QueueItem, Room, Song } from '../../core/model';
import type { RoomActions } from './useRoomActions';
import { HOLD_MS, useHold } from './useHold';

const RECENT_LIMIT = 8;

// How long each queued song is. A link song's length is unknown until Stage plays it, so
// `unknownLinkSec` stands in: a typical song for estimates, the host's limit for "is the TV offline".
export function durationOf(songs: ReadonlyMap<string, Song>, unknownLinkSec = 240) {
  return (item: QueueItem) =>
    (item.source === 'link' ? (item.meta?.durationSec ?? unknownLinkSec) : songs.get(item.songId)?.durationSec) ?? 240;
}

export function NowPlayingTab({
  room, songs, uid, isHost, actions, nowMs,
}: {
  room: Room;
  songs: ReadonlyMap<string, Song>;
  uid: string;
  isHost: boolean;
  actions: RoomActions;
  nowMs: number;
}) {
  const [confirmStop, setConfirmStop] = useState(false);
  const duration = durationOf(songs);
  const timings = itemTimings(room, duration, nowMs);
  const mine = placeInLine(room, uid, duration, nowMs);
  const playing = room.now && room.queue[0]?.id === room.now.itemId;
  const locked = playing ? 1 : 0;
  const singerName = (id: string) => room.singers[id]?.name ?? 'Someone';

  // The last few distinct library songs that were sung, newest first, for "Sing again".
  const recent = [...room.history]
    .reverse()
    .filter((h, i, all) => all.findIndex((x) => x.songId === h.songId) === i && songs.has(h.songId))
    .slice(0, RECENT_LIMIT);

  return (
    <section>
      <p className="place" data-testid="my-place">
        {mine.next === null
          ? 'You have no songs in the list yet.'
          : mine.next.place === 1 && playing
            ? "You're singing now!"
            : `You're ${ordinal(mine.next.place)}, ${etaLabel(mine.next.startsInSec)}.`}
      </p>

      {playing && room.queue[0]!.singerUid === uid && !isHost && (
        <div className="stop-song">
          {confirmStop ? (
            <>
              <button onClick={() => { setConfirmStop(false); void actions.stopMySong(); }}>Yes, stop my song</button>
              <button onClick={() => setConfirmStop(false)}>Keep singing</button>
            </>
          ) : (
            <button onClick={() => setConfirmStop(true)}>Stop my song</button>
          )}
        </div>
      )}

      {isHost && (
        <div className="host-controls" role="group" aria-label="Host controls">
          {room.now?.state === 'paused' ? (
            <button onClick={() => void actions.control('resume')}>Resume</button>
          ) : (
            <button disabled={!room.now} onClick={() => void actions.control('pause')}>Pause</button>
          )}
          <button disabled={!room.now} onClick={() => void actions.control('skip')}>Skip</button>
        </div>
      )}

      {room.queue.length === 0 ? (
        <p className="muted">Nothing in the list yet. Add a song in Find.</p>
      ) : (
        <ol className="queue">
          {room.queue.map((item, i) => {
            const title = describeItem(item, songs).title;
            const singer = room.singers[item.singerUid];
            const isNow = i < locked;
            return (
              <li key={item.id} className={item.singerUid === uid ? 'mine' : undefined}>
                <span className="place-no">{timings.get(item.id)?.place ?? i + 1}</span>
                <div>
                  <strong>{title}</strong>
                  <span className="muted">
                    {singer?.avatar} {singerName(item.singerUid)}{item.source === 'link' ? ' · from link' : ''}
                    {isNow ? ` · ${room.now?.state === 'next-up' ? 'next up' : room.now?.state === 'paused' ? 'paused' : 'now singing'}` : ` · ${etaLabel(timings.get(item.id)?.startsInSec ?? 0)}`}
                  </span>
                </div>
                {!isNow && (
                  <span className="row-actions">
                    <MoveButton
                      label={`Move ${title} up`}
                      arrow="↑"
                      disabled={i - 1 < locked}
                      onTap={() => void actions.move(item.id, i - 1)}
                      onHold={() => void actions.move(item.id, locked)}
                    />
                    <MoveButton
                      label={`Move ${title} down`}
                      arrow="↓"
                      disabled={i + 1 >= room.queue.length}
                      onTap={() => void actions.move(item.id, i + 1)}
                      onHold={() => void actions.move(item.id, room.queue.length - 1)}
                    />
                    <button aria-label={`Remove ${title}`} onClick={() => void actions.remove(item.id)}>✕</button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {room.queue.length > locked + 3 && (
        <p className="muted hint">Tip: tap ↑ or ↓ to move a song one place. Hold for {HOLD_MS / 1000} seconds to send it to the top or the bottom.</p>
      )}

      {recent.length > 0 && (
        <>
          <h2>Recently sung</h2>
          <ul className="songs">
            {recent.map((h) => (
              <li key={h.songId}>
                <div>
                  <strong>{songs.get(h.songId)!.title}</strong>
                  <span className="muted">{songs.get(h.songId)!.artist}</span>
                </div>
                <button aria-label={`Sing ${songs.get(h.songId)!.title} again`} onClick={() => void actions.singAgain(h.songId)}>Sing again</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// Tap: one place. Hold: all the way. The hold shows as a slow fill so it is clear something is happening.
function MoveButton({ label, arrow, disabled, onTap, onHold }: { label: string; arrow: string; disabled: boolean; onTap: () => void; onHold: () => void }) {
  const { props, holding } = useHold(onTap, onHold);
  return (
    <button {...props} className={holding ? 'move holding' : 'move'} aria-label={label} disabled={disabled}>
      {arrow}
    </button>
  );
}
