import { useEffect, useState } from 'react';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { currentSearch, MAP_URL, readUrlParam, urlParamUpdate } from '../../../shared/urlSchema';

/** The stop a link names on this agency (?stop=ttc::1234, as the main map writes it), read once as the page opens; else null. */
export function useLinkedStop(slug: string): string | null {
  const [stopId] = useState(() => {
    const [agency, id] = readUrlParam(currentSearch(), MAP_URL.stop)?.split('::') ?? [];
    return agency === slug && id ? id : null;
  });
  return stopId;
}

/** CIV-6392: the open stop card's stop in the address, as on Live, so a shared link opens it again; gone with the page. */
export function useStudioStopLink(slug: string, stopId: string | null) {
  useEffect(() => { syncUrlParams(urlParamUpdate(MAP_URL.stop, stopId ? `${slug}::${stopId}` : null)); }, [slug, stopId]);
  useEffect(() => () => syncUrlParams(urlParamUpdate(MAP_URL.stop, null)), []);
}
