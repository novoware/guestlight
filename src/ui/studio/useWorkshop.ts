import { useCallback, useEffect, useRef, useState } from 'react';
import { linked, sameLibrary, type EditResult, type LibraryData } from '../../core/libraryEdit';
import { LibraryChangedError, type StoredLibrary } from '../../ports/LibraryWriter';
import { describeEdit } from './messages';
import { useStudioPorts } from './studioPorts';

export interface Notice {
  kind: 'ok' | 'error';
  text: string;
  reload?: boolean; // offer to read the library again
}

const contents = ({ songs, artists, lists }: LibraryData): LibraryData => ({ songs, artists, lists });

// The host's working copy of their library: what is published (base) and what they are editing
// (draft). Edits change only the draft; Publish writes it as the next version.
export function useWorkshop(uid: string) {
  const { writer } = useStudioPorts();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [base, setBase] = useState<StoredLibrary | null>(null);
  const [draft, setDraftState] = useState<LibraryData | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [attempt, setAttempt] = useState(0);
  const draftRef = useRef<LibraryData | null>(null);

  const setDraft = useCallback((library: LibraryData) => {
    draftRef.current = library;
    setDraftState(library);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    writer.read(uid).then(
      (stored) => {
        if (cancelled) return;
        const library = linked(stored);
        setBase(library);
        setDraft(contents(library));
        setNotice(null);
        setStatus('ready');
      },
      () => !cancelled && setStatus('error'),
    );
    return () => {
      cancelled = true;
    };
  }, [writer, uid, attempt, setDraft]);

  const changed = base !== null && draft !== null && !sameLibrary(contents(base), draft);

  // Runs an edit on the draft. Gives back why it was refused, or null when it went through.
  const apply = useCallback(
    (edit: (library: LibraryData) => EditResult | { ok: false; error: 'duplicate' }): string | null => {
      const result = edit(draftRef.current!);
      if (!result.ok) return describeEdit(result.error);
      setDraft(result.library);
      setNotice(null);
      return null;
    },
    [setDraft],
  );

  // Gives back what was published, or null when nothing was.
  const publish = async (): Promise<LibraryData | null> => {
    if (!base || !draftRef.current || publishing) return null;
    const sending = draftRef.current;
    setPublishing(true);
    try {
      const { version } = await writer.publish(uid, sending, base.version);
      setBase({ version, ...contents(sending) });
      setNotice({ kind: 'ok', text: `Published as version ${version}. Guests already in a party can tap Refresh songs in Me to get it.` });
      return sending;
    } catch (e) {
      if (e instanceof LibraryChangedError) {
        setNotice({
          kind: 'error',
          text: 'The library was changed somewhere else since you opened it, so your edits cannot be published over it. Reload to see the newer version (your edits here will be lost).',
          reload: true,
        });
      } else if ((e as { code?: string } | null)?.code === 'permission-denied') {
        setNotice({ kind: 'error', text: 'This Google account is not on the list of hosts, so it cannot publish. Ask the owner to add you.' });
      } else {
        setNotice({ kind: 'error', text: 'Could not publish. Check your connection and try again. Your changes are still here.' });
      }
      return null;
    } finally {
      setPublishing(false);
    }
  };

  const discard = () => {
    if (base) setDraft(contents(base));
    setNotice(null);
  };

  return {
    status, base, draft, changed, publishing, notice,
    apply, setDraft, publish, discard,
    reload: () => setAttempt((n) => n + 1),
  };
}

export type Workshop = ReturnType<typeof useWorkshop>;
