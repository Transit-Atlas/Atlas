import { useEffect, useState, type ReactNode } from 'react';
import ArrowLink from '../components/ui/ArrowLink';
import EmptyPage from '../components/ui/EmptyPage';
import { NO_FREQUENCY_PAGE_BODY, MAP_LINK } from '../../shared/noticeCopy';
import { HOME_PATH } from '../../shared/rules/paths';
import { fetchPageDocument } from '../lib/embeddedData';
import { LOADED_PATH, loadInFull } from '../lib/loadedPath';

/** Pages already read this visit, by address, so going back to one shows it at once. */
const pagesRead = new Map<string, unknown>();

/**
 * The data of a prerendered page (Agency, Area, Region, the agency list): the `data` prop the prerender passes, else this
 * page's own numbers read from the JSON embedded next to the app root. CIV-6157: a page reached by a link inside Atlas isn't
 * the one this document was loaded for, so its numbers are read from its own HTML, fetched from the site; when that can't be
 * read (an address that redirects, a refused request, a newer deploy) the browser loads the page in full, which settles all
 * of those. On the dev server, which has no prerendered HTML, a page with neither loads from `loadDev`. A page passes
 * none in a production build, or its files would ship: the one it reads is the whole agency list (CIV-7753). `lookedUp` turns true once the lookup has finished. The route gives each address its own page
 * (PagePerAddress), so `slug` never changes under this.
 */
export function useEmbeddedPageData<T>(
  dataProp: T | undefined,
  slug: string | undefined,
  readEmbedded: (slug: string | undefined, from?: Document) => T | null,
  loadDev: ((slug: string | undefined) => Promise<T | null>) | undefined,
): { data: T | null; lookedUp: boolean } {
  const [data, setData] = useState<T | null>(() => dataProp ?? readEmbedded(slug) ?? (typeof window === 'undefined' ? null : pagesRead.get(window.location.pathname) as T | undefined) ?? null);
  // Not found is only shown once the lookup has finished; until then the page is blank, never a 404 flash.
  const [lookedUp, setLookedUp] = useState(() => !!data || (!import.meta.env.DEV && (typeof window === 'undefined' || window.location.pathname === LOADED_PATH)));
  useEffect(() => {
    if (data || lookedUp) return;
    if (import.meta.env.DEV) {
      void loadDev?.(slug).then(found => { setData(found); setLookedUp(true); });
      return;
    }
    let left = false;
    const path = window.location.pathname;
    void fetchPageDocument(path).then(page => {
      const found = page && readEmbedded(slug, page);
      if (found) pagesRead.set(path, found);
      if (left) return;
      if (found) { setData(found); setLookedUp(true); } else loadInFull();
    });
    return () => { left = true; };
  }, [data, lookedUp, slug, readEmbedded, loadDev]);
  return { data, lookedUp };
}

/** What a page with no data shows: a blank page until the lookup has finished, then the not-found page. */
export function MissingPage({ lookedUp, title }: { lookedUp: boolean; title: ReactNode }) {
  if (!lookedUp) return <main className="min-h-screen bg-[var(--bg-app)]" aria-busy="true" />;
  return <EmptyPage title={title} body={NO_FREQUENCY_PAGE_BODY} action={<ArrowLink href={HOME_PATH}>{MAP_LINK}</ArrowLink>} />;
}
