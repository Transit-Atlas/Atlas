import { areaRegionTitle } from '../areaRegions';
import { agencyIndexHeadingHref, agencyPagePath, areaPagePath } from '../pagePaths';
import { SITE_NAME } from '../pageNames';
import { SITE_URL, resolvePageSeo, type PageSeo, type SeoMode } from '../seo';
import { agencyDatasetDescription, agencyPageDescription } from './description';
import { formatIso } from './dates';
import { agencyPageTitle } from './titles';
import { agencyIntroPlace } from './places';
import type { AgencyPageSummary, Crumb } from './types';
import { HOME_PATH } from '../rules/paths';

/** Atlas > Country > State or province > primary city > Agency. The city is the config's displayArea, else its first listed city. */
export function agencyBreadcrumbs(a: AgencyPageSummary, area?: { slug: string; name: string; page?: boolean }, regionPage?: string): Crumb[] {
  const crumbs: Crumb[] = [{ name: SITE_NAME, href: HOME_PATH }];
  // #1521: there are no country pages, so the country (and a state or province with no page) links to its heading in
  // the /agencies list; every step but the last needs a link for the breadcrumb markup to pass.
  if (a.country) crumbs.push({ name: a.country, href: agencyIndexHeadingHref(a.country) });
  if (a.region) crumbs.push({ name: a.region, href: regionPage ?? (a.country ? agencyIndexHeadingHref(a.country, a.region) : undefined) });
  if (area) crumbs.push({ name: areaRegionTitle(area), ...(area.page !== false ? { href: areaPagePath(area.slug) } : {}) });
  else if (a.city && a.city !== a.region && a.city !== a.displayName) crumbs.push({ name: a.city });
  crumbs.push({ name: a.displayName });
  return crumbs;
}

/** Everything the head needs for an agency page, in the same shape as the other routes. */
export function resolveAgencySeo(
  a: AgencyPageSummary,
  ctx: { mode: SeoMode; origin?: string; intro?: string; description?: string; /** The page's path (AgencyPageData.path); a parent's differs from agencyPagePath. */ path?: string; /** AgencyPageData.pageTitle, told apart from the other pages' (#1291). */ pageTitle?: string },
): PageSeo {
  return resolvePageSeo(ctx, { title: ctx.pageTitle ?? agencyPageTitle(a), description: ctx.description ?? agencyPageDescription(a, ctx.intro), path: ctx.path ?? agencyPagePath(a.slug) });
}

/** Organization (the agency), BreadcrumbList and Dataset. No FAQ markup. */
export function agencyPageJsonLd(a: AgencyPageSummary, canonicalUrl: string, origin: string, area?: { slug: string; name: string; page?: boolean }, intro?: string, regionPage?: string): object {
  const crumbs = agencyBreadcrumbs(a, area, regionPage);
  const modified = formatIso(a.lastRefreshedAt);
  // A city that is the state itself ("Colorado" for a statewide service) is named once, not "Colorado, Colorado" (#1130).
  const place = [a.city, a.region, a.country].filter((p, i, all): p is string => !!p && p !== all[i + 1]).join(', ');
  // #1283: the areas the intro names, from the same rule; else the agency's city.
  const served = agencyIntroPlace(a, area).all;
  const areasServed = served.every(p => p.title) ? served.map(p => p.title!) : null;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${canonicalUrl}#agency`,
        name: a.name,
        ...(a.websiteUrl ? { url: a.websiteUrl, sameAs: [a.websiteUrl] } : {}),
        areaServed: areasServed ? areasServed.map(name => ({ '@type': 'Place', name })) : { '@type': 'Place', name: place || a.displayName },
      },
      {
        '@type': 'BreadcrumbList',
        // #1521: a middle step with no page of its own (a city) is left out, so every step but the last has a link.
        itemListElement: crumbs.filter((c, i) => c.href || i === crumbs.length - 1).map((c, i, kept) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: c.name,
          ...(c.href ? { item: `${origin}${c.href}` } : i === kept.length - 1 ? { item: canonicalUrl } : {}),
        })),
      },
      {
        '@type': 'Dataset',
        name: `${a.name} scheduled service frequency`,
        description: agencyDatasetDescription(a, intro),
        url: canonicalUrl,
        isAccessibleForFree: true,
        creator: { '@type': 'Organization', name: 'Civic Minds', url: `${SITE_URL}/` },
        about: { '@id': `${canonicalUrl}#agency` },
        ...(modified ? { dateModified: modified } : {}),
      },
    ],
  };
}
