import { useEffect, useRef, useState } from 'react';

/**
 * CIV-5532: a dev page's "fetch JSON, then loading, could not load, or the figures" read, the one copy the internal pages
 * share. `state` uses PageLoadState's words ('loading' | 'error'), so a page can hand it straight to that component.
 * `read` picks the figures out of the JSON; null (or a failed fetch) is 'error'. A null `url` waits ('loading').
 * `reload` refetches; with `keep`, the last figures stay on screen while it does (a table that refreshes after a save).
 */
type JsonLoad<T> = { state: 'loading'; data: null } | { state: 'error'; data: null } | { state: 'ready'; data: T };

const LOADING = { state: 'loading', data: null } as const;
const FAILED = { state: 'error', data: null } as const;

export function useFetchJson<T>(url: string | null, read: (json: unknown) => T | null | undefined, { reload = 0, keep = false }: { reload?: number; keep?: boolean } = {}): JsonLoad<T> {
  const [load, setLoad] = useState<JsonLoad<T>>(LOADING);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    if (!keep) setLoad(LOADING);
    if (url == null) return;
    let live = true;
    fetch(url).then(r => r.json()).then(json => {
      const data = readRef.current(json);
      if (live) setLoad(data == null ? FAILED : { state: 'ready', data });
    }).catch(() => { if (live) setLoad(FAILED); });
    return () => { live = false; };
  }, [url, reload, keep]);
  return load;
}
