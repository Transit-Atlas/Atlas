/** CIV-5667: an agency's page identity (display name, city, country and config fields) for the agency-page build. */
import { readFileSync } from 'node:fs';
import { earliestFeedExpiry, type SupplementalFeedExpiryEntry } from '../../shared/feedAvailability';
import type { AgencyPageIdentity } from '../../shared/agencyPages';
import { trimRedundantCity } from '../../shared/agencyPages';
import { countryForRegion } from '../../shared/regionCountry';
import { agencyNames } from '../../shared/agencyName';

export type CatalogAgency = AgencyPageIdentity & SupplementalFeedExpiryEntry & { lastRefreshedAt?: string | null; listingEndedOn?: string | null; displayArea?: string; timezone?: string | null; noFeedEnd?: boolean; noFeedEndRolling?: boolean; timetableChangedAt?: string | null };

/** The agency's own config file: the source for its short name, label place and primary area. */
function readConfig(slug: string): { commonName?: string; shortName?: string; labelPlace?: string; displayArea?: string; parentAgency?: string; pageSlug?: string; pageTitleQualifier?: string } {
  try {
    return JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8'));
  } catch {
    return {};
  }
}

/** Primary city: the config's displayArea when set, else the first city the agency lists. */
export function primaryCity(a: { displayArea?: string; cities?: string[]; region?: string; name: string }): string {
  return a.displayArea?.trim() || a.cities?.[0]?.split(',')[0]?.trim() || a.region || a.name;
}

/**
 * "TTC (Toronto)": short name (else the display name) plus a place in brackets.
 * - `labelPlace` in the agency config wins ("YRT (York Region)"); an empty one drops the bracket.
 * - Otherwise the place is the config's displayArea, else the first city the agency lists, but that
 *   city is dropped when the name already names a region, county or district ("Durham Region
 *   Transit"), since the first city is then often just where the stops happen to be densest.
 */
export function displayNameFor(a: CatalogAgency & { shortName?: string; labelPlace?: string }): string {
  const { primary, secondary } = agencyNames({ name: a.name, cities: a.cities, displayArea: a.displayArea }).card;
  const base = a.shortName ?? primary;
  if (a.labelPlace !== undefined) return trimRedundantCity(a.labelPlace ? `${base} (${a.labelPlace})` : base);
  if (a.shortName) return trimRedundantCity(`${a.shortName} (${primaryCity(a)})`);
  if (!a.displayArea && REGIONAL_NAME.test(primary)) return primary;
  return trimRedundantCity(secondary ? `${primary} (${secondary})` : primary);
}

const REGIONAL_NAME = /\b(Region|Regional|County|Counties|District|Area|Corridor|Municipality|Rural)\b/i;

export function identityFor(a: CatalogAgency) {
  const cfg = readConfig(a.slug);
  const full = { ...a, shortName: cfg.shortName, labelPlace: cfg.labelPlace, displayArea: cfg.displayArea ?? a.displayArea };
  return {
    slug: a.slug,
    name: a.name,
    ...(cfg.commonName ? { commonName: cfg.commonName } : {}),
    region: a.region,
    displayName: displayNameFor(full),
    city: primaryCity(full),
    country: countryForRegion(a.region) ?? undefined,
    center: a.center,
    bbox: a.bbox,
    websiteUrl: a.websiteUrl,
    // CIV-1277: its parent agency, and the page URL and title qualifier of a member whose slug the parent's page takes.
    ...(cfg.parentAgency ? { parentAgency: cfg.parentAgency } : {}),
    ...(cfg.pageSlug ? { pageSlug: cfg.pageSlug } : {}),
    ...(cfg.pageTitleQualifier ? { pageTitleQualifier: cfg.pageTitleQualifier } : {}),
    // Every feed's end, as the map reads it (earliestFeedExpiry): a supplemental rail feed that ends first ends the page's schedule too.
    validThrough: earliestFeedExpiry(a),
    ...(a.timezone ? { timezone: a.timezone } : {}),
    ...(a.listingEndedOn ? { listingEndedOn: a.listingEndedOn } : {}),
    // CIV-3115: no end date given, and when the timetable last changed.
    ...(a.noFeedEnd ? { noFeedEnd: true } : {}),
    ...(a.noFeedEnd && a.noFeedEndRolling ? { noFeedEndRolling: true } : {}),
    ...(a.timetableChangedAt ? { timetableChangedAt: a.timetableChangedAt } : {}),
  };
}
