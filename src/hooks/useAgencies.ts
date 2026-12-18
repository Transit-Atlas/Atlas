import { useCallback, useEffect, useState } from 'react';
import type { Agency } from '../App';
import { getAgencyArtifactUrls, getAgencyCatalogUrl, ATLAS_MODE } from '../../shared/config';
import { isAgencyVisibleInBrowser } from '../../shared/agencyVisibility';
import { markAtlasOnce } from '../lib/performance';
import { agencyPreviewOnly } from '../../shared/agencyShows';
import { reportLoadFailure } from '../lib/errorReports';
import type { LoadStatus } from './loadState.ts';

/** The shared load status (loadState.ts); kept under this name for the agency catalog's readers. */
export type AgenciesLoadState = LoadStatus;

/** Fill in R2 artifact URLs for catalog entries that don't carry their own. */
export function withArtifactUrls(a: Agency): Agency {
  if (a.url) return a;
  const arts = getAgencyArtifactUrls(a.slug, { previewOnly: agencyPreviewOnly(a) });
  return { ...a, url: arts.url, stopsUrl: a.stopsUrl ?? arts.stopsUrl, corridorsUrl: a.corridorsUrl ?? arts.corridorsUrl };
}

let pendingCatalog: Promise<Agency[]> | null = null;

/**
 * The agency catalog as the browser shows it: the agencies visible in this build, with their artifact URLs.
 * Fetched once and shared, as loadHistoryConfig shares History's config: every caller in the same mount asks at
 * once, and each used to download and parse the same catalog itself. A failed fetch is not remembered, so the
 * next ask (including a retry) tries again.
 */
export function loadAgencyCatalog(): Promise<Agency[]> {
  if (!pendingCatalog) {
    pendingCatalog = (async () => {
      const r = await fetch(getAgencyCatalogUrl());
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json() as { agencies: Agency[] };
      return data.agencies
        .filter((a: Agency) => isAgencyVisibleInBrowser(a, { mode: ATLAS_MODE }))
        .map(withArtifactUrls);
    })().catch(err => {
      pendingCatalog = null;
      throw err;
    });
  }
  return pendingCatalog;
}

/** Loads and enriches the agency registry (public/data/index.json). Shared by App and any
 * standalone page (e.g. Diagnostics) that needs the same agency list without the rest of
 * App's state (live vehicles, history, feed-refresh banner, etc). */
export function useAgencies() {
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [agenciesLoadState, setAgenciesLoadState] = useState<AgenciesLoadState>('loading');

  const load = useCallback(() => {
    setAgenciesLoadState('loading');
    loadAgencyCatalog()
      .then(list => {
        setAgencies(list);
        markAtlasOnce('agency-catalog-ready');
        setAgenciesLoadState('ready');
      })
      .catch(() => { setAgenciesLoadState('error'); reportLoadFailure('index'); });
  }, []);

  useEffect(() => { load(); }, [load]);

  return { agencies, agenciesLoadState, retry: load };
}
