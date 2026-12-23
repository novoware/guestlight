import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Player } from '../../ports/Player';
import { useStudioPorts } from './studioPorts';

const PreviewContext = createContext<(videoId: string) => void>(() => undefined);

// Asks for a video to be shown in the preview player.
export const usePreview = () => useContext(PreviewContext);

// One preview player for the whole workshop. It is created the first time a preview is asked
// for and kept after that; every later preview is loaded into it, and closing only pauses it.
// Nothing is drawn over the video.
export function PreviewProvider({ children }: { children: ReactNode }) {
  const { createPlayer } = useStudioPorts();
  const [request, setRequest] = useState<{ videoId: string; n: number } | null>(null);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);

  useEffect(() => {
    if (!request || !container.current) return;
    if (!player.current) player.current = createPlayer(container.current);
    const active = player.current;
    void active.ready().then(() => active.load(request.videoId));
  }, [request, createPlayer]);

  const show = (videoId: string) => {
    setOpen(true);
    setRequest((r) => ({ videoId, n: (r?.n ?? 0) + 1 }));
  };
  const close = () => {
    player.current?.pause();
    setOpen(false);
  };

  return (
    <PreviewContext.Provider value={show}>
      <section className="preview" aria-label="Preview" hidden={!open}>
        <div className="preview-frame">
          <div ref={container} />
        </div>
        <button onClick={close}>Close preview</button>
      </section>
      {children}
    </PreviewContext.Provider>
  );
}
