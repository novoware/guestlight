import { useCallback, useEffect, useMemo, useState } from 'react';
import { AI_PROVIDERS, CuratorError, type AiProvider } from '../../ports/Curator';
import { useStudioPorts } from './studioPorts';

const CHOICE = 'aiProvider';
const keyName = (p: AiProvider) => `${p}Key`;
const modelName = (p: AiProvider) => `${p}Model`;

export type SaveResult = { problem: string } | { warning?: string };

// Which AI the host chose, and its key and model, all kept in this browser only.
export function useAi() {
  const { settings, curator, aiDefaults } = useStudioPorts();
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [saved, setSaved] = useState<{ provider: AiProvider; key?: string; model: string } | null>(null);

  useEffect(() => {
    void settings.get(CHOICE).then((c) => {
      const known = AI_PROVIDERS.find((p) => p.id === c);
      if (known) setProvider(known.id);
    });
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([settings.get(keyName(provider)), settings.get(modelName(provider))]).then(([key, model]) => {
      if (!cancelled) setSaved({ provider, key: key || undefined, model: model || aiDefaults[provider] });
    });
    return () => {
      cancelled = true;
    };
  }, [settings, provider, aiDefaults]);

  const current = saved?.provider === provider ? saved : null;
  const key = current?.key;
  const model = current?.model ?? aiDefaults[provider];
  const name = AI_PROVIDERS.find((p) => p.id === provider)!.name;
  const ai = useMemo(() => (key ? curator(provider, key, model) : null), [provider, key, model, curator]);

  const choose = useCallback(
    (next: AiProvider) => {
      setProvider(next);
      void settings.set(CHOICE, next).catch(() => undefined);
    },
    [settings],
  );

  // Tries a key and model with one small question before keeping them.
  const save = useCallback(
    async (typedKey: string, typedModel: string): Promise<SaveResult> => {
      const nextKey = typedKey.trim() || key;
      const nextModel = typedModel.trim() || aiDefaults[provider];
      if (!nextKey) return { problem: `Paste your ${name} API key first.` };
      const trial = curator(provider, nextKey, nextModel);
      let warning: string | undefined;
      try {
        await trial.singer('Queen');
        warning = trial.takeNotice?.();
      } catch (error) {
        // A used-up allowance or a busy model still proves nothing is wrong with the key.
        if (!(error instanceof CuratorError && (error.code === 'quota' || error.code === 'busy'))) {
          return { problem: error instanceof CuratorError ? error.message : `Something went wrong talking to ${name}.` };
        }
        warning = error.message;
      }
      try {
        await settings.set(keyName(provider), nextKey);
        await settings.set(modelName(provider), nextModel);
      } catch {
        return { problem: 'This browser would not save the key. Private browsing can cause this.' };
      }
      setSaved({ provider, key: nextKey, model: nextModel });
      return warning ? { warning } : {};
    },
    [key, provider, name, curator, settings, aiDefaults],
  );

  const remove = useCallback(async () => {
    await settings.remove(keyName(provider)).catch(() => undefined);
    setSaved({ provider, model });
  }, [settings, provider, model]);

  return { loaded: current !== null, provider, name, hasKey: key !== undefined, model, ai, choose, save, remove };
}
