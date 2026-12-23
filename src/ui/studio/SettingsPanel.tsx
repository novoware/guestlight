import { useState } from 'react';
import { describeYouTubeError, useYouTube } from './useYouTube';

export function SettingsPanel() {
  const yt = useYouTube();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (!yt.loaded) return <p className="muted">Loading…</p>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const problem = await yt.saveKey(typed);
      if (problem) setNote({ kind: 'error', text: problem });
      else {
        setTyped('');
        setNote({ kind: 'ok', text: 'Key saved in this browser.' });
      }
    } catch (error) {
      setNote({ kind: 'error', text: describeYouTubeError(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings">
      <h2>YouTube API key</h2>
      <p className="muted">
        Studio uses your own YouTube Data API key to look up videos and search. The key is kept in this browser only. It is never
        saved to your library or sent anywhere but YouTube. You will need to enter it again in any other browser.
      </p>
      <p data-testid="key-status">{yt.hasKey ? 'A key is saved in this browser.' : 'No key is saved in this browser yet.'}</p>

      <form onSubmit={save} className="key-form">
        <label>
          {yt.hasKey ? 'Replace the key' : 'Paste your key'}
          <input type="password" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        <div className="row">
          <button className="primary" type="submit" disabled={busy || !typed.trim()}>
            {busy ? 'Checking…' : 'Save key'}
          </button>
          {yt.hasKey && (
            <button type="button" disabled={busy} onClick={() => void yt.removeKey().then(() => setNote({ kind: 'ok', text: 'Key removed from this browser.' }))}>
              Remove key
            </button>
          )}
        </div>
      </form>
      {note && <p role={note.kind === 'error' ? 'alert' : 'status'}>{note.text}</p>}

      <h3>Searches today</h3>
      <p data-testid="search-count">
        {yt.searchesUsed} of {yt.dailySearches} used. The count starts again at midnight Pacific time. It is an estimate: YouTube
        keeps the real count.
      </p>
      <p className="muted">
        To get a key: in Google Cloud Console, create a project, turn on the YouTube Data API v3, and create an API key. Restrict
        it to this site and to that API.
      </p>
    </section>
  );
}
