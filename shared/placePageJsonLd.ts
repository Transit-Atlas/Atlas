import { SITE_URL } from './seo';
import { SITE_NAME } from './pageNames';
import { agencyIndexHeadingHref } from './pagePaths';

/**
 * CIV-5644: the area and region pages' JSON-LD in one copy: a BreadcrumbList (site, country, this page; not shown on the
 * page) and a Dataset for the place's transit frequency.
 */
export function placePageJsonLd(place: { title: string; country: string; description: string; modified: string | null | undefined }, canonicalUrl: string, origin: string): object {
  const crumbs = [{ name: SITE_NAME, item: `${origin}/` }, { name: place.country, item: `${origin}${agencyIndexHeadingHref(place.country)}` }, { name: place.title, item: canonicalUrl }];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })),
      },
      {
        '@type': 'Dataset',
        name: `${place.title} transit frequency`,
        description: place.description,
        url: canonicalUrl,
        isAccessibleForFree: true,
        spatialCoverage: { '@type': 'Place', name: `${place.title}, ${place.country}` },
        creator: { '@type': 'Organization', name: 'Civic Minds', url: `${SITE_URL}/` },
        ...(place.modified ? { dateModified: place.modified } : {}),
      },
    ],
  };
}
