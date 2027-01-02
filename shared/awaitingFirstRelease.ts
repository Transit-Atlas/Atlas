import { agencyCount } from './agencyGroups';
import awaiting from './data/awaiting-first-release.json';

/**
 * CIV-7362: agencies just made public whose files no data release holds yet. The map update builds from main, so the setting that shows an agency merges before the
 * release that carries its files, and a site deployed in between would list an agency it can't load. The site build leaves these out of its catalogs until the agency
 * has its page: the pages are made from a published release, so a page means its files are live. A name left here after that changes nothing.
 */
export function awaitingFirstRelease(pages: ReadonlyArray<{ slug: string }>, listed: readonly string[] = awaiting as string[]): string[] {
  const released = new Set(pages.map(p => p.slug));
  return listed.filter(slug => !released.has(slug));
}

/** A catalog without these agencies, its count with it (a parent agency's feeds count once, as in shared/agencyCatalog.ts). */
export function withoutAgencies<A extends { slug: string; parentAgency?: string | null }, C extends { agencyCount: number; agencies: A[] }>(catalog: C, slugs: ReadonlySet<string>): C {
  const agencies = catalog.agencies.filter(a => !slugs.has(a.slug));
  return { ...catalog, agencyCount: agencyCount(agencies), agencies };
}
