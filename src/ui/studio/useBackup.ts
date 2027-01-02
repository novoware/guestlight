import { useEffect, useState } from 'react';
import { backupText, newestFirst, oldBackups, type BackupFile } from '../../core/backup';
import type { LibraryData } from '../../core/libraryEdit';
import { parseLibraryJson } from '../../core/libraryTransfer';
import { BackupError } from '../../ports/Backup';
import { useStudioPorts } from './studioPorts';

// "guestlight-2027-01-02-130405.json", in UTC.
const backupName = (nowMs: number) => `guestlight-${new Date(nowMs).toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '')}.json`;

const describe = (error: unknown) => (error instanceof BackupError ? error.message : 'Something went wrong talking to Google Drive.');

// The host's Drive backup: whether it is on (remembered in this browser), saving and restoring.
export function useBackup(uid: string) {
  const { backup, settings, now } = useStudioPorts();
  const name = `driveBackup:${uid}`;
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [files, setFiles] = useState<BackupFile[] | null>(null);

  useEffect(() => {
    if (!backup) return;
    let cancelled = false;
    void settings.get(name).then((value) => !cancelled && setOn(value === 'on'));
    // Loaded ahead, so that a click can open Google's window at once.
    void backup.prepare().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [backup, settings, name]);

  // Call from a click. Gives back what does the work once access is there, so that other work
  // (publishing) does not have to wait for Google's window.
  const withAccess = () => {
    const access: Promise<{ error: unknown } | null> = backup!.connect().then(
      () => null,
      (error: unknown) => ({ error }),
    );
    return async (work: () => Promise<string | null>) => {
      setBusy(true);
      setMessage(null);
      try {
        const failed = await access;
        if (failed) throw failed.error;
        const text = await work();
        if (text) setMessage({ kind: 'ok', text });
        return true;
      } catch (error) {
        setMessage({ kind: 'error', text: `Drive backup: ${describe(error)}` });
        return false;
      } finally {
        setBusy(false);
      }
    };
  };

  const write = async (library: LibraryData) => {
    await backup!.save(backupName(now()), backupText(library));
    let kept = await backup!.list();
    for (const file of oldBackups(kept)) await backup!.remove(file.id);
    kept = newestFirst(kept).filter((f) => !oldBackups(kept).includes(f));
    setFiles((shown) => (shown ? kept : shown));
    return 'Backed up to Google Drive.';
  };

  const remember = async (value: boolean) => {
    setOn(value);
    await (value ? settings.set(name, 'on') : settings.remove(name)).catch(() => undefined);
  };

  return {
    available: backup !== null,
    on, busy, message, files,
    connect: () =>
      void withAccess()(async () => {
        await remember(true);
        return 'Connected. Your library is backed up each time you publish.';
      }),
    disconnect: () => {
      setFiles(null);
      setMessage(null);
      void remember(false);
    },
    backUp: (library: LibraryData) => void withAccess()(() => write(library)),
    // For Publish: call in the click, then give it what was published.
    afterPublish: () => {
      if (!on || !backup) return null;
      const run = withAccess();
      return (library: LibraryData) => (library.songs.length ? run(() => write(library)) : undefined);
    },
    show: () =>
      void withAccess()(async () => {
        setFiles(newestFirst(await backup!.list()));
        return null;
      }),
    restore: (file: BackupFile, load: (library: LibraryData) => void) =>
      void withAccess()(async () => {
        const parsed = parseLibraryJson(await backup!.read(file.id));
        if (!parsed.ok) throw new BackupError('That file is not a GuestLight library.');
        load(parsed.library);
        const left = parsed.problems.length ? ` ${parsed.problems.length} entries could not be read.` : '';
        return `Restored. Press Refresh now above, check the songs, then Publish.${left}`;
      }),
  };
}

export type BackupTools = ReturnType<typeof useBackup>;
