import { useEffect, useState } from 'react';

// The current time, refreshed every few seconds, for "about 14 min" labels. Stage writes no
// progress ticks, so phones work these out from the room and the clock.
export function useNow(everyMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
