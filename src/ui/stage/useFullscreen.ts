import { useEffect, useState } from 'react';

export function enterFullscreen(): void {
  void document.documentElement.requestFullscreen?.().catch(() => {});
}

export function exitFullscreen(): void {
  void document.exitFullscreen?.().catch(() => {});
}

// True while the page is full screen. It follows the browser, so pressing Esc on a keyboard or
// Back on a TV remote leaves full screen and the layout follows.
export function useFullscreen(): boolean {
  const [on, setOn] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const update = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  return on;
}
