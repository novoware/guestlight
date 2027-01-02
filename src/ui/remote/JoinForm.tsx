import { useState, type FormEvent } from 'react';
import { Wordmark } from '../Brand';
import { useAuthStore } from '../hooks/stores';
import type { JoinError } from '../../ports/RoomSync';
import { usePorts } from '../ports';
import { AVATARS, MAX_NAME, loadProfile, saveProfile } from './profile';

const MESSAGES: Record<JoinError, string> = {
  'invalid-code': 'That party code does not look right.',
  rejected: 'Could not join. Scan the QR code on the TV again, or ask the host.',
  'invalid-name': `Pick a name up to ${MAX_NAME} letters long.`,
  'not-signed-in': 'Still getting ready. Try again in a moment.',
  'try-again': 'The party is busy. Try again.',
};

export function JoinForm({ code, joinKey, onJoined }: { code: string; joinKey: string | null; onJoined: () => void }) {
  const { sync, auth } = usePorts();
  const isHost = useAuthStore((st) => st.user?.isHost === true);
  const [profile, setProfile] = useState(loadProfile);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await sync.join(code, joinKey, { name: profile.name.trim(), avatar: profile.avatar });
    setBusy(false);
    if (result.ok) {
      saveProfile({ ...profile, name: profile.name.trim() });
      onJoined();
    } else {
      setError(MESSAGES[result.error]);
    }
  };

  return (
    <main className="remote join" data-testid="remote">
      <Wordmark height={52} />
      <h1>Join the party</h1>
      <p className="muted">Room {code}</p>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Your name
          <input
            autoFocus
            value={profile.name}
            maxLength={MAX_NAME}
            autoComplete="nickname"
            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
          />
        </label>
        <fieldset>
          <legend>Pick an icon</legend>
          <div className="avatars">
            {AVATARS.map((a) => (
              <button
                type="button"
                key={a}
                aria-pressed={profile.avatar === a}
                aria-label={`Icon ${a}`}
                onClick={() => setProfile({ ...profile, avatar: a })}
              >
                {a}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="primary" disabled={busy || profile.name.trim() === ''}>
          {busy ? 'Joining…' : 'Join'}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
      {!isHost && (
        <p className="host-signin">
          Hosting this party?{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              setError(null);
              auth.signInHost().catch((e: unknown) => setError(e instanceof Error ? e.message : 'Sign-in failed'));
            }}
          >
            Sign in with Google
          </button>
        </p>
      )}
      <p className="muted"><a href={`${import.meta.env.BASE_URL}privacy`} target="_blank" rel="noreferrer">Privacy</a></p>
    </main>
  );
}
