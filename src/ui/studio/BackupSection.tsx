import type { LibraryData } from '../../core/libraryEdit';
import { ConfirmButton } from '../Confirm';
import type { BackupTools } from './useBackup';

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function BackupSection({
  backup, library, setLibrary,
}: {
  backup: BackupTools;
  library: LibraryData;
  setLibrary: (library: LibraryData) => void;
}) {
  if (!backup.available) return null;
  return (
    <section aria-label="Google Drive backup">
      <h2>Google Drive backup</h2>
      {!backup.on ? (
        <>
          <p className="muted">
            Keeps the last 10 copies in a hidden folder in your Drive that only GuestLight can open. Removing GuestLight from Drive’s settings deletes them.
          </p>
          <button disabled={backup.busy} onClick={backup.connect}>Connect Drive</button>
        </>
      ) : (
        <>
          <p className="muted">Your library is backed up each time you publish.</p>
          <div className="row">
            <button disabled={backup.busy || library.songs.length === 0} onClick={() => backup.backUp(library)}>Back up now</button>
            <button disabled={backup.busy} onClick={backup.show}>Restore…</button>
            <button disabled={backup.busy} onClick={backup.disconnect}>Turn off</button>
          </div>
          {backup.files?.length === 0 && <p className="muted">No backups yet.</p>}
          <ul>
            {backup.files?.map((file) => (
              <li key={file.id} className="row">
                <p>{when(file.createdAt)}</p>
                <ConfirmButton label="Restore" confirmLabel="Yes, replace everything" onConfirm={() => backup.restore(file, setLibrary)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
