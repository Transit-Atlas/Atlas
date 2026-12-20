import { useEffect, useState } from 'react';

/**
 * The current time (epoch ms), re-read every `ms` ms while `enabled` (default true). `deps` are the caller's reset
 * keys: when they change, the clock re-reads now at once and the interval restarts, as each Live ticker did on its
 * own data. Callers convert to seconds where they read seconds.
 */
export function useNowSec(ms: number, deps: readonly unknown[] = [], enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are the caller's reset keys, passed through.
  }, deps);
  return now;
}
