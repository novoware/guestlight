import type { BackupFile } from '../core/backup';
import { BackupError, type Backup } from '../ports/Backup';

// A Backup for tests: keeps the files in memory.
export function createFakeBackup(initial: { name: string; text: string }[] = []) {
  let n = 0;
  let refusal: string | null = null;
  const files: (BackupFile & { text: string })[] = initial.map((f) => ({ ...f, id: `f${++n}`, createdAt: n }));
  const backup: Backup = {
    async prepare() {},
    async connect() {
      if (refusal) throw new BackupError(refusal);
    },
    async save(name, text) {
      files.push({ name, text, id: `f${++n}`, createdAt: n });
    },
    async list() {
      return files.map(({ id, name, createdAt }) => ({ id, name, createdAt }));
    },
    async read(id) {
      return files.find((f) => f.id === id)!.text;
    },
    async remove(id) {
      files.splice(files.findIndex((f) => f.id === id), 1);
    },
  };
  return { backup, files, refuse: (why: string | null) => (refusal = why) };
}
