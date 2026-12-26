import { useState } from 'react';
import { AI_PROVIDERS, type AiProvider } from '../../ports/Curator';
import { useAi } from './useAi';

const WHERE: Record<AiProvider, string> = {
  gemini: 'Get a key in Google AI Studio. It has a free tier.',
  claude: 'Get a key in the Claude Console. It is paid by use, so set a spending limit there.',
  openai: 'Get a key on the OpenAI platform. It is paid by use (a ChatGPT subscription does not cover it), so set a spending limit there.',
};

export function AiSettings() {
  const ai = useAi();
  const [key, setKey] = useState('');
  const [model, setModel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const result = await ai.save(key, model ?? ai.model);
    setBusy(false);
    if ('problem' in result) setNote({ kind: 'error', text: result.problem });
    else {
      setKey('');
      setModel(null);
      setNote({ kind: 'ok', text: result.warning ? `Saved in this browser. ${result.warning}` : 'Saved in this browser.' });
    }
  };

  return (
    <>
      <h2>AI for the curator</h2>
      <label>
        Which AI
        <select
          value={ai.provider}
          disabled={busy}
          onChange={(e) => {
            setKey('');
            setModel(null);
            setNote(null);
            ai.choose(e.target.value as AiProvider);
          }}
        >
          {AI_PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <p className="muted">
        {WHERE[ai.provider]} The key is kept in this browser only. {ai.name} is sent your requests, song titles, singers and
        public video titles, never anything about guests.
      </p>
      {ai.loaded && (
        <>
          <p data-testid="ai-status">
            {ai.hasKey ? `A ${ai.name} key is saved in this browser.` : `No ${ai.name} key is saved in this browser yet.`}
          </p>
          <form onSubmit={save} className="key-form">
            <label>
              {ai.hasKey ? `Replace the ${ai.name} key` : `Paste your ${ai.name} key`}
              <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
            </label>
            <label>
              {ai.name} model
              <input spellCheck={false} value={model ?? ai.model} onChange={(e) => setModel(e.target.value)} />
            </label>
            <div className="row">
              <button className="primary" type="submit" disabled={busy || (!key.trim() && (!ai.hasKey || model === null))}>
                {busy ? 'Checking…' : `Save ${ai.name} settings`}
              </button>
              {ai.hasKey && (
                <button type="button" disabled={busy} onClick={() => void ai.remove().then(() => setNote({ kind: 'ok', text: `${ai.name} key removed from this browser.` }))}>
                  Remove {ai.name} key
                </button>
              )}
            </div>
          </form>
        </>
      )}
      {note && <p role={note.kind === 'error' ? 'alert' : 'status'}>{note.text}</p>}
    </>
  );
}
