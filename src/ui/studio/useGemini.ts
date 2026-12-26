import { useCallback, useEffect, useMemo, useState } from 'react';
import { CuratorError } from '../../ports/Curator';
import { useStudioPorts } from './studioPorts';

const KEY_NAME = 'geminiKey';
const MODEL_NAME = 'geminiModel';

// The host's Gemini key and model, kept in this browser only.
export function useGemini() {
  const { settings, curator, defaultModel } = useStudioPorts();
  const [loaded, setLoaded] = useState(false);
  const [key, setKey] = useState<string | undefined>();
  const [model, setModel] = useState(defaultModel);

  useEffect(() => {
    let cancelled = false;
    Promise.all([settings.get(KEY_NAME), settings.get(MODEL_NAME)]).then(([k, m]) => {
      if (cancelled) return;
      setKey(k || undefined);
      setModel(m || defaultModel);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [settings, defaultModel]);

  const ai = useMemo(() => (key ? curator(key, model) : null), [key, model, curator]);

  // Tries a key and model with one small question before keeping them. Gives back why not.
  const save = useCallback(
    async (typedKey: string, typedModel: string): Promise<string | null> => {
      const nextKey = typedKey.trim() || key;
      const nextModel = typedModel.trim() || defaultModel;
      if (!nextKey) return 'Paste your Gemini API key first.';
      try {
        await curator(nextKey, nextModel).singer('Queen');
      } catch (error) {
        // A used-up allowance still proves the key is real.
        if (!(error instanceof CuratorError && error.code === 'quota')) {
          return error instanceof CuratorError ? error.message : 'Something went wrong talking to Gemini.';
        }
      }
      try {
        await settings.set(KEY_NAME, nextKey);
        await settings.set(MODEL_NAME, nextModel);
      } catch {
        return 'This browser would not save the key. Private browsing can cause this.';
      }
      setKey(nextKey);
      setModel(nextModel);
      return null;
    },
    [key, curator, settings, defaultModel],
  );

  const remove = useCallback(async () => {
    await settings.remove(KEY_NAME).catch(() => undefined);
    setKey(undefined);
  }, [settings]);

  return { loaded, hasKey: key !== undefined, model, ai, save, remove };
}
