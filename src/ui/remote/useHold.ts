import { useEffect, useRef, useState } from 'react';

export const HOLD_MS = 3_000;

// A button that does one thing when tapped and another when held down for HOLD_MS. A tap works
// the same from the keyboard. `holding` is true while the finger is down, for a fill animation.
export function useHold(onTap: () => void, onHold: () => void, ms = HOLD_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const [holding, setHolding] = useState(false);
  const latest = useRef({ onTap, onHold });
  latest.current = { onTap, onHold };

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => stop, []);

  return {
    holding,
    props: {
      onPointerDown: (e: { button?: number }) => {
        if (e.button !== undefined && e.button > 0) return;
        held.current = false;
        setHolding(true);
        timer.current = setTimeout(() => {
          timer.current = null;
          held.current = true;
          setHolding(false);
          latest.current.onHold();
        }, ms);
      },
      onPointerUp: stop,
      onPointerLeave: () => {
        stop();
        held.current = false; // the finger slid off: no click will follow
      },
      onPointerCancel: () => {
        stop();
        held.current = false;
      },
      // The click that ends a long hold must not also count as a tap.
      onClick: () => {
        if (held.current) held.current = false;
        else latest.current.onTap();
      },
      onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(), // phones' long-press menu
    },
  };
}
