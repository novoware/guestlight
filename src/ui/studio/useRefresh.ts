import { useEffect, useState } from 'react';
import type { LibraryData } from '../../core/libraryEdit';
import { refreshSongs } from '../../core/refresh';
import type { Apply } from './messages';
import { useStudioPorts } from './studioPorts';
import { describeYouTubeError, KEY_NAME } from './useYouTube';

export interface Refresh {
  busy: boolean;
  hasKey: boolean | null; // null until read
  result: { kind: 'ok' | 'error'; text: string } | null;
  run(): Promise<void>; // looks every song up again
}

const count = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

// One check of the whole library against YouTube, shared by the reminder and the Reports tab.
// The key is read when it is needed, since the host may have only just saved it; `seen` changes
// when the host moves to another tab, and the key is looked for again.
export function useRefresh(library: LibraryData | null, apply: Apply, seen: string): Refresh {
  const { settings, youtube, now } = useStudioPorts();
  const [busy, setBusy] = useState(false);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [result, setResult] = useState<Refresh['result']>(null);

  useEffect(() => {
    let cancelled = false;
    void settings.get(KEY_NAME).then((key) => !cancelled && setHasKey(Boolean(key)));
    return () => {
      cancelled = true;
    };
  }, [settings, seen]);

  const run = async () => {
    if (!library || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const key = await settings.get(KEY_NAME);
      if (!key) {
        setResult({ kind: 'error', text: 'Add your YouTube API key on the Settings tab first.' });
        return;
      }
      const ids = library.songs.map((s) => s.id);
      const videos = await youtube(key).videos(ids);
      let broke = 0;
      apply((l) => {
        const refreshed = refreshSongs(l, ids, videos, now());
        broke = refreshed.broke.length;
        return { ok: true, library: refreshed.library };
      });
      const stopped = broke ? ` ${count(broke)} no longer ${broke === 1 ? 'plays' : 'play'}: see Reports.` : '';
      setResult({ kind: 'ok', text: `Checked ${count(ids.length)}.${stopped} Publish to save.` });
    } catch (error) {
      setResult({ kind: 'error', text: describeYouTubeError(error) });
    } finally {
      setBusy(false);
    }
  };

  return { busy, hasKey, result, run };
}
