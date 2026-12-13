import { useEffect, useState, type ReactNode } from 'react';
import ArrowLink from '../components/ui/ArrowLink';
import EmptyPage from '../components/ui/EmptyPage';
import { NO_FREQUENCY_PAGE_BODY, MAP_LINK } from '../../shared/noticeCopy';
import { HOME_PATH } from '../../shared/rules/paths';

/**
 * The data of a prerendered page (Agency, Area, Region): the `data` prop the prerender passes, else this page's own
 * numbers read from the JSON embedded next to the app root. On the dev server, which has no prerendered HTML, a page
 * with neither loads from `loadDev` (dead code in production builds). `lookedUp` turns true once the lookup has finished.
 */
export function useEmbeddedPageData<T>(
  dataProp: T | undefined,
  slug: string | undefined,
  readEmbedded: (slug: string | undefined) => T | null,
  loadDev: (slug: string | undefined) => Promise<T | null>,
): { data: T | null; lookedUp: boolean } {
  const [data, setData] = useState<T | null>(() => dataProp ?? readEmbedded(slug));
  // Not found is only shown once the lookup has finished; until then the page is blank, never a 404 flash.
  const [lookedUp, setLookedUp] = useState(() => !!data || !import.meta.env.DEV);
  useEffect(() => {
    if (data || !import.meta.env.DEV) return;
    void loadDev(slug).then(found => { setData(found); setLookedUp(true); });
  }, [data, slug, loadDev]);
  return { data, lookedUp };
}

/** What a page with no data shows: a blank page until the lookup has finished, then the not-found page. */
export function MissingPage({ lookedUp, title }: { lookedUp: boolean; title: ReactNode }) {
  if (!lookedUp) return <main className="min-h-screen bg-[var(--bg-app)]" aria-busy="true" />;
  return <EmptyPage title={title} body={NO_FREQUENCY_PAGE_BODY} action={<ArrowLink href={HOME_PATH}>{MAP_LINK}</ArrowLink>} />;
}
