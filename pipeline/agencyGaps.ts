/**
 * CIV-7360: which agencies with a public timetable Atlas doesn't carry (read by discover-gaps.ts, tested without the network).
 * An agency counts as carried only by its timetable's address, its id (Mobility Database or US federal) or its whole name in
 * the same state or province. Where it runs is never used: the old search skipped any system within 25 km of one Atlas has,
 * so campuses, suburbs and small cities beside a big system never showed (32 of 268 found, CIV-7350).
 */
import JSZip from 'jszip';
import { nameWords, STATE_POSTAL } from '../shared/agencyNameMatch.js';
import { totalDepartures } from '../shared/combinedService.js';
import { addDaysYmd, ymdToDate } from '../shared/ymdDates.js';
import { normalizeFeedUrl } from './agencyIdentity.js';
import { readFeedTables } from './feedDates.js';
import { calendarWithTrips, latestAdvertisedServiceDate } from './feedFreshness.js';
import { feedZipProblem, hasDataRow } from './feedZipCheck.js';
import type { GtfsCalendar, GtfsCalendarDate } from '../types/gtfs.js';
import { servicesRunningOn } from './serviceDates.js';
import { zipEntry } from './zipRows.js';

export type GapConfig = { slug: string; region?: string; officialName?: string } & Record<string, unknown>;

/** One row of the Mobility Database's feeds_v2.csv. */
export interface MdbFeed {
  id: string;
  data_type: string;
  status: string;
  'location.country_code': string;
  'location.subdivision_name': string;
  'location.municipality': string;
  provider: string;
  name: string;
  features: string;
  'redirect.id': string;
  'urls.direct_download': string;
  'urls.latest': string;
}

/** One agency's mode and year in the US National Transit Database (yearly totals). */
export interface NtdServiceRow { ntd: string; agency: string; city: string; state: string; year: string; mode: string; rides: string }

/** A timetable address an agency gave the National Transit Database. */
export interface NtdLinkRow { ntd_id: string; weblink?: { url?: string } }

export interface GapAgency {
  /** "NTD 60278" or the Mobility Database id. */
  id: string;
  name: string;
  place: string;
  region: string;
  country: 'US' | 'CA';
  /** Rides a year, all fixed-route modes; null where there is no federal figure. */
  ridesAYear: number | null;
  /** Its timetable's addresses, the agency's own first. */
  feeds: string[];
  /** The Atlas agency that gives this file to the federal list as well as its own, so its routes may already be there. */
  reportedBy?: string;
}

/** Federal modes with no timetable to draw: demand response, vanpool and demand-response taxi. */
const NO_TIMETABLE_MODES = new Set(['DR', 'VP', 'DT']);

const REGIONS: Readonly<Record<string, string>> = { ...STATE_POSTAL, PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands' };

/** Words that say an agency is an agency. "City", "County" and "Line" stay: Milwaukee's streetcar is the City's, its buses the County's. */
// "Department" stays too: Rhode Island's Department of Transportation runs a ferry, its Public Transit Authority the buses.
const PLAIN_WORDS = new Set(['the', 'of', 'inc', 'llc', 'transit', 'transportation', 'authority', 'system', 'service', 'services', 'public', 'agency',
  'company', 'corporation', 'district', 'regional', 'area']);

/** An address as one key: the scheme, "www.", case and a trailing slash don't make another file. */
export const addressKey = (url: string): string => normalizeFeedUrl(url).toLowerCase().replace(/^www\./, '');

const regionKey = (region: string | undefined): string => nameWords(region ?? '').join(' ');

/** A name as the words that tell it apart, in any order; '' when none do. */
export function nameKey(name: string): string {
  return [...new Set(nameWords(name).filter(w => !PLAIN_WORDS.has(w)))].sort().join(' ');
}

/** A listed name and its parts: "City of X, dba: Y (Z)" is known by the whole, by "City of X", by "Y" and by "Z". */
export function nameParts(name: string): string[] {
  return [...new Set([name, ...name.split(/,?\s*\bdba\b:?|[()|;/]| - /i)].map(p => p.replace(/^[\s,]+|[\s,]+$/g, '')).filter(Boolean))];
}

/** A federal entry's name as the public knows it: the "doing business as" part when it has one. */
const publicName = (name: string): string => name.split(/,?\s*\bdba\b:?/i).map(p => p.trim()).filter(Boolean).at(-1) ?? name;

function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (value && typeof value === 'object') for (const v of Object.values(value)) yield* strings(v);
}

const listOf = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === 'string' && !!v.trim());

export type MatchedBy = 'address' | 'id' | 'name';

/** What Atlas already carries, hidden agencies included, by address, id and name. */
export class Carried {
  private readonly addresses = new Map<string, string>();
  private readonly mdbIds = new Map<string, string>();
  private readonly ntdIds = new Map<string, string>();
  private readonly names = new Map<string, string>();

  constructor(configs: readonly GapConfig[], feeds: readonly MdbFeed[]) {
    // "BC Transit" names two dozen systems in one province, so on its own it is no agency's name.
    const official = new Map<string, number>();
    const officialKey = (c: GapConfig) => `${regionKey(c.region)}|${nameKey(c.officialName ?? '')}`;
    for (const c of configs) official.set(officialKey(c), (official.get(officialKey(c)) ?? 0) + 1);
    for (const c of configs) {
      if (typeof c.ntdId === 'string') this.ntdIds.set(c.ntdId, c.slug);
      for (const s of strings(c)) {
        if (/^https?:/i.test(s)) this.addresses.set(addressKey(s), c.slug);
        for (const [id] of s.matchAll(/\b(?:mdb|tld|ntd|tfs|tdg)-\d+\b/g)) this.mdbIds.set(id, c.slug);
        for (const [, id] of s.matchAll(/\bNTD (?:ID )?(\d{5})\b/g)) this.ntdIds.set(id, c.slug);
      }
      const shared = (official.get(officialKey(c)) ?? 0) > 1;
      const own = [...listOf(c.commonName), ...listOf(c.shortName), ...listOf(c.fullNames), ...listOf(c.searchAliases), ...listOf(c.formerNames),
        ...(shared ? [] : listOf(c.officialName)), ...listOf(c.nameQualifier).map(q => `${c.officialName} ${q}`)];
      for (const name of own) {
        const key = nameKey(name);
        if (key) this.names.set(`${regionKey(c.region)}|${key}`, c.slug);
      }
    }
    // A feed the database moved to a new id is the same feed, in either direction.
    for (let grew = true; grew;) {
      grew = false;
      for (const f of feeds) {
        for (const to of (f['redirect.id'] ?? '').split(/[|,; ]+/).filter(Boolean)) {
          const [from, target] = [this.mdbIds.get(f.id), this.mdbIds.get(to)];
          if (from && !target) { this.mdbIds.set(to, from); grew = true; }
          if (target && !from) { this.mdbIds.set(f.id, target); grew = true; }
        }
      }
    }
  }

  private byName(names: readonly string[], region: string): string | undefined {
    for (const name of names.flatMap(nameParts)) {
      const key = nameKey(name);
      const slug = key ? this.names.get(`${regionKey(region)}|${key}`) : undefined;
      if (slug) return slug;
    }
    return undefined;
  }

  /** The Atlas agency that has this one, and what showed it; null when none does. */
  find(q: { mdbId?: string; ntdId?: string; addresses: readonly string[]; names: readonly string[]; region: string }): { slug: string; by: MatchedBy } | null {
    const id = (q.ntdId && this.ntdIds.get(q.ntdId)) || (q.mdbId && this.mdbIds.get(q.mdbId));
    if (id) return { slug: id, by: 'id' };
    for (const url of q.addresses) {
      const slug = this.addresses.get(addressKey(url));
      if (slug) return { slug, by: 'address' };
    }
    const slug = this.byName(q.names, q.region);
    return slug ? { slug, by: 'name' } : null;
  }
}

/** Why an agency is left off the list for good, by id or address (Atlas-Internal docs/data/gap-ruled-out.json). */
export interface RuledOut { id?: string; feed?: string; name: string; reason: string }

export interface GapSearch {
  gaps: GapAgency[];
  /** Matched by name alone, kept on the list's file so a wrong match can be seen. */
  nameOnly: Array<{ id: string; name: string; region: string; slug: string }>;
  /** Left off without opening a file, kept on the list's file: a federal reporter whose file another one on the list also gives, and feeds named as on-demand service. */
  sharesFile: Array<{ id: string; name: string; region: string; with: string }>;
  onDemand: Array<{ id: string; name: string; region: string }>;
  /** Database rows marked as no longer running. */
  inactive: number;
  ruledOut: number;
}

/** Every agency on the two lists that Atlas doesn't carry and nobody has ruled out, one entry each. Files aren't opened yet. */
export function findGaps(input: { configs: readonly GapConfig[]; mdb: readonly MdbFeed[]; service: readonly NtdServiceRow[]; links: readonly NtdLinkRow[]; ruledOut?: readonly RuledOut[] }): GapSearch {
  const carried = new Carried(input.configs, input.mdb);
  const outIds = new Set((input.ruledOut ?? []).flatMap(r => (r.id ? [r.id] : [])));
  const outFeeds = new Set((input.ruledOut ?? []).flatMap(r => (r.feed ? [addressKey(r.feed)] : [])));
  const isOut = (id: string, feeds: readonly string[]) => outIds.has(id) || feeds.some(u => outFeeds.has(addressKey(u)));
  const result: GapSearch = { gaps: [], nameOnly: [], sharesFile: [], onDemand: [], inactive: 0, ruledOut: 0 };
  const byAddress = new Map<string, GapAgency>();
  const byName = new Map<string, GapAgency>();
  /** Addresses of agencies ruled out, so the other list doesn't bring the same one back. */
  const ruledOutAddresses = new Set<string>();
  /** Addresses a carried agency reports. Atlas reads one; a second is often another town's service it runs (Elk Grove's, by SacRT). */
  const reported = new Map<string, string>();
  const add = (gap: GapAgency, names: readonly string[]) => {
    result.gaps.push(gap);
    for (const url of gap.feeds) byAddress.set(addressKey(url), gap);
    for (const key of names.flatMap(nameParts).map(nameKey)) if (key) byName.set(`${regionKey(gap.region)}|${key}`, gap);
  };

  const links = new Map<string, string[]>();
  for (const row of input.links) {
    const url = row.weblink?.url?.trim();
    const id = row.ntd_id.padStart(5, '0');
    if (url && !links.get(id)?.includes(url)) links.set(id, [...(links.get(id) ?? []), url]);
  }
  const latest = new Map<string, NtdServiceRow & { total: number }>();
  for (const row of input.service) {
    if (NO_TIMETABLE_MODES.has(row.mode)) continue;
    const kept = latest.get(row.ntd);
    const rides = Number(row.rides) || 0;
    if (!kept || row.year > kept.year) latest.set(row.ntd, { ...row, total: rides });
    else if (row.year === kept.year) kept.total += rides;
  }
  for (const [ntd, row] of [...latest].sort((a, b) => b[1].total - a[1].total)) {
    const region = REGIONS[row.state] ?? row.state;
    const id = `NTD ${ntd}`;
    const feeds = links.get(ntd) ?? [];
    const name = publicName(row.agency);
    const found = carried.find({ ntdId: ntd, addresses: feeds, names: [row.agency], region });
    const out = !found && isOut(id, feeds);
    if (found || out) {
      for (const url of feeds) if (found) reported.set(addressKey(url), found.slug); else ruledOutAddresses.add(addressKey(url));
      if (found?.by === 'name') result.nameOnly.push({ id, name, region, slug: found.slug });
      if (out) result.ruledOut++;
      continue;
    }
    // Two federal reporters can share one file (a campus and its town): the busier one stands for both.
    const busier = feeds.map(url => byAddress.get(addressKey(url))).find(Boolean);
    if (busier) { result.sharesFile.push({ id, name, region, with: busier.id }); continue; }
    add({ id, name, place: `${row.city}, ${row.state}`, region, country: 'US', ridesAYear: row.total, feeds }, [row.agency]);
  }

  for (const f of input.mdb) {
    const country = f['location.country_code'];
    if (f.data_type !== 'gtfs' || (country !== 'US' && country !== 'CA')) continue;
    if (f.status !== 'active') { if (f.status === 'inactive') result.inactive++; continue; }
    const feeds = [f['urls.direct_download'], f['urls.latest']].filter(Boolean);
    if (!feeds.length) continue;
    const region = f['location.subdivision_name'] || '';
    const ntdId = /^ntd-(\d{5})/.exec(f.id)?.[1];
    const found = carried.find({ mdbId: f.id, ntdId, addresses: feeds, names: [f.provider, f.name ?? ''], region });
    if (found) {
      if (found.by === 'name') result.nameOnly.push({ id: f.id, name: f.provider, region, slug: found.slug });
      continue;
    }
    if (isOut(f.id, feeds)) { result.ruledOut++; continue; }
    // "Flex" feeds are on-demand service.
    if (/\bflex\b/i.test(f.name ?? '')) { result.onDemand.push({ id: f.id, name: f.provider, region }); continue; }
    if (feeds.some(url => ruledOutAddresses.has(addressKey(url)))) continue;
    const same = feeds.map(url => byAddress.get(addressKey(url))).find(Boolean)
      ?? nameParts(f.provider).map(nameKey).filter(Boolean).map(key => byName.get(`${regionKey(region)}|${key}`)).find(Boolean);
    if (same) {
      for (const url of feeds) if (!same.feeds.some(u => addressKey(u) === addressKey(url))) same.feeds.push(url);
      continue;
    }
    const reportedBy = feeds.map(url => reported.get(addressKey(url))).find(Boolean);
    const place = [f['location.municipality'], region].filter(Boolean).join(', ');
    add({ id: f.id, name: f.provider, place, region, country, ridesAYear: null, feeds, ...(reportedBy ? { reportedBy } : {}) }, [f.provider]);
  }
  return result;
}

export interface TimetableRead {
  routes: number;
  /** Trips on an ordinary weekday in the coming weeks (the middle one of the days read). */
  weekdayTrips: number;
  /** The most trips on any day read. */
  busiestDay: number;
  /** The last date a trip runs, YYYYMMDD. */
  ends: string | null;
  /** False when nothing runs from today on. */
  current: boolean;
  /** False when the file has no route shapes, so Atlas can't draw it. */
  hasRouteLines: boolean;
  /** True when frequencies.txt repeats some trips: the counts above are then too low. */
  repeatsTrips: boolean;
}

/** The weeks read for a usual weekday: from next week, long enough that a holiday week isn't the middle one. */
const READ_FROM_DAY = 7;
const READ_TO_DAY = 49;
/** How far ahead service may start and still count: a summer ferry's timetable is current in winter. */
const LOOK_AHEAD_DAYS = 366;

/** What a downloaded timetable holds from `today` on; throws with the reason when the file can't be used. */
export async function readTimetable(buf: Buffer, today: string): Promise<TimetableRead> {
  const problem = await feedZipProblem(buf);
  if (problem) throw new Error(problem);
  const tables = await readFeedTables(buf);
  const trips = new Map<string, number>();
  for (const t of tables.trips) trips.set(t.service_id, (trips.get(t.service_id) ?? 0) + 1);
  const used = calendarWithTrips(tables.calendar, tables.calendarDates, trips.keys());
  const calendar = used.calendar as unknown as GtfsCalendar[];
  const calendarDates = used.calendarDates as unknown as GtfsCalendarDate[];
  const ends = latestAdvertisedServiceDate({ calendarEnds: calendar.map(c => c.end_date), calendarDates });
  const tripsOn = (date: string) => totalDepartures([...servicesRunningOn(calendar, calendarDates, date)].map(id => trips.get(id)));
  const weekdays: number[] = [];
  let busiestDay = 0;
  for (let day = 0; day <= READ_TO_DAY; day++) {
    const date = addDaysYmd(today, day);
    if (!ends || date > ends) break;
    const count = tripsOn(date);
    busiestDay = Math.max(busiestDay, count);
    const dow = ymdToDate(date).getDay();
    if (day >= READ_FROM_DAY && dow > 0 && dow < 6) weekdays.push(count);
  }
  for (let day = READ_TO_DAY + 1; !busiestDay && ends && day <= LOOK_AHEAD_DAYS && addDaysYmd(today, day) <= ends; day++) busiestDay = tripsOn(addDaysYmd(today, day));
  const zip = await JSZip.loadAsync(buf);
  const shapes = zipEntry(zip, 'shapes.txt'), frequencies = zipEntry(zip, 'frequencies.txt');
  return {
    routes: tables.routes.length,
    weekdayTrips: weekdays.sort((a, b) => a - b)[Math.floor(weekdays.length / 2)] ?? 0,
    busiestDay,
    ends,
    current: busiestDay > 0,
    hasRouteLines: !!shapes && await hasDataRow(shapes),
    repeatsTrips: !!frequencies && await hasDataRow(frequencies),
  };
}

/** A timetable ending this soon is flagged: it may be over before anyone adds it. */
const ENDS_SOON_DAYS = 21;

/** What to know before adding an agency, in plain words; empty when nothing stands out. */
export function gapNotes(gap: Pick<GapAgency, 'reportedBy'>, feed: string, read: TimetableRead, today: string): string[] {
  const notes: string[] = [];
  if (gap.reportedBy) notes.push(`reported by ${gap.reportedBy}: check its routes aren't there already`);
  if (/datatools-511ny/i.test(feed)) notes.push('on 511NY terms: ask Ryan first');
  if (!read.hasRouteLines) notes.push('no route lines in the file');
  if (read.ends && read.ends <= addDaysYmd(today, ENDS_SOON_DAYS)) notes.push('timetable ends soon');
  if (read.repeatsTrips) notes.push('some trips are written as frequencies: it runs more than counted');
  else if (Math.max(read.weekdayTrips, read.busiestDay) <= 2) notes.push('two or fewer trips a day');
  return notes;
}

/** Whether enough files opened to replace last week's list: when most addresses fail, the fault is this run's, not the agencies'. */
export function enoughOpened(tried: number, unopened: number): boolean {
  return tried === 0 || unopened <= tried / 2;
}

/** Most rides a year first, then those with no federal figure by trips on a weekday. */
export function byRidesThenTrips(a: { ridesAYear: number | null; weekdayTrips?: number; name: string }, b: { ridesAYear: number | null; weekdayTrips?: number; name: string }): number {
  return (b.ridesAYear ?? -1) - (a.ridesAYear ?? -1) || (b.weekdayTrips ?? 0) - (a.weekdayTrips ?? 0) || a.name.localeCompare(b.name);
}
