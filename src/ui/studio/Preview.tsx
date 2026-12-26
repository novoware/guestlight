import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Player } from '../../ports/Player';
import { useStudioPorts } from './studioPorts';

export interface PreviewRequest {
  videoId: string;
  title: string;
  sub?: string; // singer or channel
}

interface Preview {
  show(request: PreviewRequest): void;
  videoId: string | null; // what the open preview is showing
  actions: HTMLElement | null; // a panel may put buttons for that video here (createPortal)
}

const PreviewContext = createContext<Preview>({ show: () => undefined, videoId: null, actions: null });

export const usePreview = () => useContext(PreviewContext);

// Puts a button in the preview panel while it is showing this video, so the host can act on what
// they are watching.
export function PreviewAction({ videoId, children }: { videoId: string; children: ReactNode }) {
  const preview = usePreview();
  return preview.videoId === videoId && preview.actions ? createPortal(children, preview.actions) : null;
}

// One preview player for the whole workshop. It is created the first time a preview is asked
// for and kept after that; every later preview is loaded into it, and closing only pauses it.
// It is docked beside or below the lists (styles.css), so it stays in view while they scroll.
// Nothing is drawn over the video.
export function PreviewProvider({ children }: { children: ReactNode }) {
  const { createPlayer } = useStudioPorts();
  const [request, setRequest] = useState<(PreviewRequest & { n: number }) | null>(null);
  const [open, setOpen] = useState(false);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);

  useEffect(() => {
    if (!request || !container.current) return;
    if (!player.current) player.current = createPlayer(container.current);
    const active = player.current;
    void active.ready().then(() => active.load(request.videoId));
  }, [request, createPlayer]);

  const videoId = open ? (request?.videoId ?? null) : null;
  const value = useMemo<Preview>(
    () => ({
      show(next) {
        setOpen(true);
        setRequest((r) => ({ ...next, n: (r?.n ?? 0) + 1 }));
      },
      videoId,
      actions,
    }),
    [videoId, actions],
  );
  const close = () => {
    player.current?.pause();
    setOpen(false);
  };

  return (
    <PreviewContext.Provider value={value}>
      <section className="preview" aria-label="Preview" hidden={!open}>
        <div className="preview-frame">
          <div ref={container} />
        </div>
        <div className="preview-now" data-testid="preview-now">
          <strong>{request?.title}</strong>
          {request?.sub && <span className="muted">{request.sub}</span>}
        </div>
        <div className="row">
          <div ref={setActions} className="preview-actions" />
          <button onClick={close}>Close preview</button>
        </div>
      </section>
      {children}
    </PreviewContext.Provider>
  );
}
