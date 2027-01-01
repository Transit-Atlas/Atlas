import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6142: Tri-Valley Transit (Vermont) carried LAVTA's licence link (wheelsbus.com, California). An agency's licence link is
// its own terms, or a licence several agencies really share: an open licence (Etalab, ODbL) or the terms of a region's
// data host (BC Transit, 511, MTA and the like). Two agencies on one link must be one of those, and no agency's link may sit
// on another agency's own website unless it shares that site's terms in the list below or its feed comes from that site.
const DIR = 'config/agencies';
type Config = Record<string, unknown> & { slug: string; websiteUrl?: string; dataLicense?: { url?: string } };
const configs = readdirSync(DIR)
  .filter(f => f.endsWith('.json') && f !== 'order.json')
  .map(f => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Config);

const norm = (u: string) => u.trim().toLowerCase().replace(/^http:/, 'https:').replace(/\/+$/, '');
// Indiana's cities and agencies each have their own name under in.gov (evansville.in.gov), so there the name before it counts too.
const site = (u: string): string => {
  try {
    const host = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
    return host.split('.').slice(host.endsWith('.in.gov') ? -3 : -2).join('.');
  } catch {
    return '';
  }
};
const licenceOf = (c: Config): string | null => {
  const u = c.dataLicense?.url;
  return typeof u === 'string' && u !== 'none' && u.startsWith('http') ? u : null;
};

/** Licences more than one agency really uses: open licences and regional data hosts' terms. Add one only after checking each agency's feed comes under it. */
const SHARED_LICENCES = new Set([
  'https://www.etalab.gouv.fr/wp-content/uploads/2017/04/etalab-licence-ouverte-v2.0.pdf',
  'https://opendatacommons.org/licenses/odbl/1-0',
  'https://www.bctransit.com/open-data/terms-of-use',
  'https://exo.quebec/fr/a-propos/donnees-ouvertes',
  'https://www.mta.info/developers/terms-and-conditions',
  'https://511.org/sites/default/files/pdfs/511_data_agreement_final.pdf',
  'https://511ny.org/developers/daa',
  'https://gotriangle.org/developer-resources',
  'https://drpt.virginia.gov/data/gtfs-feed-clearinghouse',
  'https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/transit-data-terms-use',
  'https://cdn.mbta.com/sites/default/files/2023-08/mbta-massdot-develop-license-agreement.pdf',
  'https://www.mass.gov/doc/developers-license-agreement-11132009/download',
  'https://www.gotransit.com/en/partner-with-us/software-developers',
  'https://kingcounty.gov/en/dept/metro/rider-tools/mobile-and-web-apps',
  'https://ridekc.org/open-data',
].map(norm));

describe('agency licence links belong to the agency (CIV-6142)', () => {
  it('there are licence links to check', () => {
    expect(configs.filter(licenceOf).length).toBeGreaterThan(300);
  });

  it('two agencies share a licence link only when it is a shared licence', () => {
    const by = new Map<string, string[]>();
    for (const c of configs) {
      const u = licenceOf(c);
      if (u) by.set(norm(u), [...(by.get(norm(u)) ?? []), c.slug]);
    }
    const bad = [...by].filter(([u, slugs]) => slugs.length > 1 && !SHARED_LICENCES.has(u)).map(([u, slugs]) => `${u}: ${slugs.join(', ')}`);
    expect(bad).toEqual([]);
  });

  it("no agency's licence link is on another agency's website, unless shared or where its feed comes from", () => {
    const siteOwners = new Map<string, string[]>();
    for (const c of configs) if (typeof c.websiteUrl === 'string') siteOwners.set(site(c.websiteUrl), [...(siteOwners.get(site(c.websiteUrl)) ?? []), c.slug]);
    const bad = configs.flatMap(c => {
      const u = licenceOf(c);
      if (!u || SHARED_LICENCES.has(norm(u))) return [];
      const own = new Set(Object.values(c).filter((v): v is string => typeof v === 'string' && v.startsWith('http')).map(site));
      const owners = siteOwners.get(site(u)) ?? [];
      return !own.has(site(u)) && owners.length > 0 && !owners.includes(c.slug) ? [`${c.slug}: ${u} (${owners.join(', ')})`] : [];
    });
    expect(bad).toEqual([]);
  });
});
