import { countryForRegion } from '../shared/regionCountry';
import { ENDED_SCHEDULE_HIDE_DAYS } from '../shared/rules/limits';
import bundledCoverage from '../shared/data/atlas-coverage.json';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { inRegionAndCountry, sameRegion } from './places';
import { rankEntries } from './rankCounts';
import { cutList, endedLongEntry, scheduleEnds } from './toolHelpers';

/**
 * The site's coverage totals the answers below give. The MCP gate swaps in its frozen copy (mcp/gate/data), so a
 * data refresh that moves the committed totals can't move a pinned answer: only code can (CIV-3199).
 */
let siteCoverage: typeof bundledCoverage = bundledCoverage;
export function useSiteCoverage(coverage: typeof bundledCoverage): void { siteCoverage = coverage; }

/** Region and country answers for list_agencies and rank_agencies, split out of tools.ts to keep it under the line limit. */

/**
 * #1700, #1702: the agencies a region or country holds that are left out by their data terms, each with its reason, so a
 * list they would be in says why they're missing (DC's only public agency is WMATA).
 */
export async function leftOutIn(what: 'ranking' | 'list', reg: string, ctry: string): Promise<string | null> {
  if (!reg && !ctry) return null;
  const excluded = await data.excludedAgencies(a => inRegionAndCountry(a.region, reg, ctry));
  const cut = cutList(excluded, 8);
  return excluded.length ? `Left out of this ${what} by their data terms, though the Atlas map shows them: ${cut.rows.map(x => `${x.name} (${x.reason})`).join('; ')}${cut.truncated ? `; and ${cut.leftOut} more` : ''}.` : null;
}

/**
 * #1701: a region no agency in Atlas has (by any of its names) says so, instead of an empty list read as "no transit
 * there". Agencies left out by their data terms count as in Atlas: their own note says why they're missing.
 */
export async function unknownRegion(reg: string): Promise<{ regionNote: string } | null> {
  if (!reg) return null;
  const all = [...await data.publicAgencies(), ...await data.excludedCatalog()];
  return all.some(a => sameRegion(a.region, reg)) ? null : { regionNote: MCP_ANSWER_NOTES.noRegion(reg) };
}

/** CIV-5509 (#1711 E6): a country no agency in Atlas has (by any of its names) says so and names the countries it does cover. */
export async function unknownCountry(ctry: string): Promise<{ countryNote: string } | null> {
  if (!ctry) return null;
  const all = [...await data.publicAgencies(), ...await data.excludedCatalog()];
  return all.some(a => data.sameCountry(countryForRegion(a.region), ctry)) ? null : { countryNote: MCP_ANSWER_NOTES.noCountry(ctry, siteCoverage.public.byCountry.map(c => c.country)) };
}

/**
 * CIV-4790 (CIV-4770: Marketing hand-summed "16,205 routes"): the agencies and routes Atlas has in a country or region, and
 * overall by country. The totals are the site's own (shared/data/atlas-coverage.json, written by coverageTotals in
 * shared/agencyIndex.ts from the same agency summaries the Agencies page counts), so the two can't disagree. What this
 * server has figures for (answeredHere), the agencies whose schedule ended over 90 days ago (not in the site total,
 * CIV-5843: the site totals count only the agencies its index lists) and the rest (left out by their data terms, or
 * with no schedules here) come from its ranking files, as separate fields.
 */
export async function networkTotals(reg: string, ctry: string) {
  const site = siteCoverage.public;
  const rows = site.byRegion.filter(r => inRegionAndCountry(r.region, reg, ctry, r.country));
  if (!rows.length) return null;
  const sum = (xs: Array<{ agencies: number; routes: number }>) => ({ agencies: xs.reduce((n, x) => n + x.agencies, 0), routes: xs.reduce((n, x) => n + x.routes, 0) });
  const total = sum(rows);
  const countryOf = (e: { country: string | null; region: string | null }) => e.country ?? countryForRegion(e.region) ?? 'Unknown';
  const feeds = await data.rankAgencies();
  const ends = await scheduleEnds();
  const entries = feeds ? (await rankEntries(feeds, false)).filter(e => inRegionAndCountry(e.region, reg, ctry, countryOf(e))) : [];
  const ended = entries.filter(e => endedLongEntry(e.members, ends));
  const served = entries.filter(e => !ended.includes(e));
  const count = (xs: typeof entries) => ({ agencies: xs.length, routes: xs.reduce((n, e) => n + e.weekdayRoutes, 0) });
  const here = count(served), over = count(ended);
  const dates = served.flatMap(e => e.members.map(m => ends.get(m.slug) ?? null)).filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  // CIV-5843: the site total already leaves the long-ended agencies out, so they are not subtracted again here.
  const left = { agencies: total.agencies - here.agencies, routes: total.routes - here.routes };
  return {
    ...total,
    ...(!ctry ? { byCountry: site.byCountry.map(c => ({ name: c.country, agencies: c.agencies, routes: c.routes })) } : !reg ? { byRegion: rows.map(r => ({ name: r.region, agencies: r.agencies, routes: r.routes })) } : {}),
    routeMeans: 'A route is one that runs on a weekday, as the agency lists its routes on its page; a parent agency (such as MTA New York) is one agency and a route in two of its feeds counts once.',
    answeredHere: here,
    ...(over.agencies ? { schedulesEnded: { ...over, note: MCP_ANSWER_NOTES.totalsEndedCounted(over.agencies, ENDED_SCHEDULE_HIDE_DAYS) } } : {}),
    ...(left.agencies > 0 ? { notAnsweredHere: left } : {}),
    ...(dates.length ? { schedulesValidThrough: { earliest: dates[0], latest: dates[dates.length - 1] } } : {}),
    note: MCP_ANSWER_NOTES.listTotalsHowToRead,
  };
}
