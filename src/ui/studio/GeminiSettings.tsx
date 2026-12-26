import { useState } from 'react';
import { useGemini } from './useGemini';

export function GeminiSettings() {
  const gemini = useGemini();
  const [key, setKey] = useState('');
  const [model, setModel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (!gemini.loaded) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const problem = await gemini.save(key, model ?? gemini.model);
    setBusy(false);
    if (problem) setNote({ kind: 'error', text: problem });
    else {
      setKey('');
      setModel(null);
      setNote({ kind: 'ok', text: 'Saved in this browser.' });
    }
  };

  return (
    <>
      <h2>Gemini API key</h2>
      <p className="muted">
        The Curator tab uses your own key from Google AI Studio. The key is kept in this browser only. Gemini is sent your
        requests, song titles, singers and public video titles, never anything about guests.
      </p>
      <p data-testid="gemini-status">
        {gemini.hasKey ? 'A Gemini key is saved in this browser.' : 'No Gemini key is saved in this browser yet.'}
      </p>
      <form onSubmit={save} className="key-form">
        <label>
          {gemini.hasKey ? 'Replace the Gemini key' : 'Paste your Gemini key'}
          <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
        <label>
          Gemini model
          <input spellCheck={false} value={model ?? gemini.model} onChange={(e) => setModel(e.target.value)} />
        </label>
        <div className="row">
          <button className="primary" type="submit" disabled={busy || (!key.trim() && (!gemini.hasKey || model === null))}>
            {busy ? 'Checking…' : 'Save Gemini settings'}
          </button>
          {gemini.hasKey && (
            <button type="button" disabled={busy} onClick={() => void gemini.remove().then(() => setNote({ kind: 'ok', text: 'Gemini key removed from this browser.' }))}>
              Remove Gemini key
            </button>
          )}
        </div>
      </form>
      {note && <p role={note.kind === 'error' ? 'alert' : 'status'}>{note.text}</p>}
    </>
  );
}
