import { useState } from 'react';
import type { LibraryData } from '../../core/libraryEdit';
import {
  applyCsv, libraryToJson, mergeImport, parseLibraryJson, songsToCsv,
  type CsvResult, type ImportProblem, type MergeResult,
} from '../../core/libraryTransfer';
import { BackupSection } from './BackupSection';
import { ConfirmButton } from '../Confirm';
import { useStudioPorts } from './studioPorts';
import type { BackupTools } from './useBackup';

type Pending =
  | { kind: 'json'; imported: LibraryData; merge: MergeResult; problems: ImportProblem[] }
  | { kind: 'csv'; result: CsvResult };

const readFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function TransferPanel({
  library, setLibrary, backup,
}: {
  library: LibraryData;
  setLibrary: (library: LibraryData) => void;
  backup: BackupTools;
}) {
  const { download, loadStarter, now } = useStudioPorts();
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);

  const showJson = (text: string) => {
    const parsed = parseLibraryJson(text);
    if (!parsed.ok) {
      setPending(null);
      setError(
        parsed.error === 'not-json'
          ? 'That file is not a GuestLight library: it is not valid JSON.'
          : 'That file is not a GuestLight library: it has no "songs" list.',
      );
      return;
    }
    setError(null);
    setPending({ kind: 'json', imported: parsed.library, merge: mergeImport(library, parsed.library, now()), problems: parsed.problems });
  };

  const pick = (kind: 'json' | 'csv') => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await readFile(file);
      if (kind === 'json') showJson(text);
      else {
        setError(null);
        setPending({ kind: 'csv', result: applyCsv(library, text) });
      }
    } catch {
      setPending(null);
      setError('Could not read that file.');
    }
  };

  const done = (next: LibraryData) => {
    setLibrary(next);
    setPending(null);
  };
  const empty = library.songs.length === 0 && library.lists.length === 0;

  return (
    <section>
      <BackupSection backup={backup} library={library} setLibrary={setLibrary} />

      <h2>Export</h2>
      <p className="muted">A JSON file holds the whole library and can be imported again. The spreadsheet is for retagging in bulk.</p>
      <div className="row">
        <button onClick={() => download('guestlight-library.json', libraryToJson(library), 'application/json')}>Download JSON</button>
        <button onClick={() => download('guestlight-songs.csv', songsToCsv(library.songs), 'text/csv')}>Download CSV</button>
      </div>

      <h2>Import</h2>
      {empty && (
        <div>
          <p className="muted">Your library is empty. The starter songs are 30 well-known karaoke songs to begin with.</p>
          <button onClick={() => void loadStarter().then(showJson, () => setError('Could not load the starter songs.'))}>Add the starter songs</button>
        </div>
      )}
      <label>
        JSON library file
        <input type="file" accept=".json,application/json" aria-label="Import JSON file" onChange={(e) => void pick('json')(e)} />
      </label>
      <label>
        Spreadsheet (CSV) with changes to songs you already have
        <input type="file" accept=".csv,text/csv" aria-label="Import CSV file" onChange={(e) => void pick('csv')(e)} />
      </label>
      {error && <p role="alert">{error}</p>}

      {pending?.kind === 'json' && (
        <div data-testid="import-preview" className="import-preview">
          <p>
            <strong>{plural(pending.merge.added, 'new song', 'new songs')}</strong>, {pending.merge.skipped} already in your library.
          </p>
          {pending.merge.stale > 0 && (
            <p>
              {plural(pending.merge.stale, 'of the new songs is', 'of the new songs are')} more than 30 days old. Guests will not see
              them until their YouTube data is refreshed.
            </p>
          )}
          <Problems problems={pending.problems} />
          <div className="row">
            <button className="primary" disabled={pending.merge.added === 0 && pending.merge.library.lists.length === library.lists.length} onClick={() => done(pending.merge.library)}>
              Add to library
            </button>
            <ConfirmButton label="Replace library…" confirmLabel="Yes, replace everything" onConfirm={() => done(pending.imported)} />
            <button onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {pending?.kind === 'csv' && (
        <div data-testid="import-preview" className="import-preview">
          <p>
            <strong>{plural(pending.result.updated, 'song will change', 'songs will change')}</strong>.
          </p>
          <Problems problems={pending.result.problems} />
          <div className="row">
            <button className="primary" disabled={pending.result.updated === 0} onClick={() => done(pending.result.library)}>
              Apply spreadsheet changes
            </button>
            <button onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

function Problems({ problems }: { problems: ImportProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <details open>
      <summary>{plural(problems.length, 'row was left out', 'rows were left out')}</summary>
      <ul>
        {problems.slice(0, 50).map((p, i) => (
          <li key={i}>{p.where}: {p.message}</li>
        ))}
      </ul>
      {problems.length > 50 && <p className="muted">and {problems.length - 50} more.</p>}
    </details>
  );
}
