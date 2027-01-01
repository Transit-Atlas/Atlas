/**
 * CIV-7507: service-dates.json, what each agency runs on yesterday's date and the next four weeks', from the archived timetable
 * each agency file was built from. Two halves, so the table never holds a release: mcp/releaseMcpFiles.ts only carries over the
 * entries that still hold and writes down what each agency's is made from (no archive); mcp/releaseServiceDates.ts, a step of its
 * own with its own time limit, reads the private archive for the rest and sends the one file.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { supplementalArchiveStem, type AgencyFeedConfig } from '../pipeline/agencyFeeds';
import { pinnedFeedExpiry, type ExpiredFeedPin } from '../pipeline/archiveSelection';
import { zipContentKey } from '../pipeline/feedPeek';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../pipeline/r2';
import { SETTINGS_READ, agencyServiceDates } from '../pipeline/serviceDateTable';
import { runWithConcurrency } from '../pipeline/utils';
import { dayNumber, ymdOf } from '../shared/dayNumbers';
import { ALL_DAYS, DAY_TYPES, type DayType } from '../shared/rules/days';
import { datesFrom, type ServiceDateTable } from '../shared/serviceDates';
import { splitPaths } from '../shared/mcpSplitStore';
import type { TimetableIndex } from '../shared/timetable';
import { cutList } from './listCut';

/** Yesterday (a service day runs past midnight), today and the next four weeks. */
const DAYS = 30;
/** Archived zips looked at for the one an agency's file was built from, newest first, when the index names none that match. */
const NEWEST_LOOKED_AT = 3;
const AT_ONCE = 4;
/** An unchanged agency's dates are made again once this few are left, so most mornings read a few timetables, not every one. */
const REMAKE_AT = 16;

/** The private archive, as this file reads it; tests give their own. */
interface DatesSource { madeFrom: string; feeds: string[] | null; read: Partial<Record<DayType, string>>; routes: Array<[id: string, name: string]> }
/** What each agency's entry is made from: its timetable zips by content, the date each day type was read on, and the routes Atlas gives. */
export interface DatesFrom { releaseId: string; agencies: Record<string, DatesSource> }
/** Beside the split files, never in them: the step that makes the table reads it on the same machine. */
/** Not a fault of the day's run: the release was built before Atlas saved this, and only a rebuild of the agency adds it. */
const NOT_NAMED = 'its file does not name every timetable it was built from';
/**
 * CIV-7929: not a fault either. A timetable that has ended and is kept on the map by an approved pin (expiredFeedPin) is read from the
 * agency's own address at each rebuild and never archived, and it runs nothing today that the table could give.
 */
const PINNED = 'its timetable has ended and is kept by an approved pin, which the archive doesn\'t hold';
const NOT_A_FAULT: readonly string[] = [NOT_NAMED, PINNED];
const OUT_OF_TIME = 'the time allowed ran out';
export const DATES_FROM_FILE = 'tmp/mcp-release/service-dates-from.json';

export interface Archive { read(key: string): Promise<Buffer | null>; list(prefix: string): Promise<Array<{ key: string; lastModified: Date | null }>> }
const r2Archive: Archive = { read: r2GetArchiveBuffer, list: r2ListArchiveObjects };

interface IndexAgency extends Partial<AgencyFeedConfig> { slug: string; expiredFeedPin?: ExpiredFeedPin | null; lastFeedVersion?: string | null; lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null; lastSupplementalFeeds?: Array<{ rawArchiveKey?: string | null }> | null }
/** The pin approves exactly the feed on record: once the agency publishes another, a missing file is a fault again. */
const pinned = (a: IndexAgency) => !!pinnedFeedExpiry(a.expiredFeedPin, { feedVersion: a.lastFeedVersion ?? null, feedExpiry: a.lastFeedExpiry ?? null });
interface BuiltFile { builtFrom?: { feed?: string; supplementalFeeds?: string[] } }

/** The date each day type's figures were read on: the reference date's week, on the weekday the timetable index names. */
export function readDates(index: Pick<TimetableIndex, 'referenceDate' | 'days'>): Partial<Record<DayType, string>> {
  const at = dayNumber(index.referenceDate.replace(/-/g, '')), monday = at - ((new Date(at * 86400000).getUTCDay() + 6) % 7);
  return Object.fromEntries(DAY_TYPES.flatMap(d => {
    const i = ALL_DAYS.findIndex(name => name === index.days[d]);
    return i < 0 ? [] : [[d, ymdOf(monday + i)]];
  }));
}

/** The archived zip whose contents are the ones named; null when none is. */
async function zipOf(archive: Archive, folder: string, contentKey: string, named: string | null | undefined): Promise<{ buf: Buffer; reads: number; lists: number } | null> {
  let reads = 0;
  const read = async (key: string) => { reads++; const buf = await archive.read(key); return buf && zipContentKey(buf) === contentKey ? buf : null; };
  const first = named ? await read(`gtfs/archive/${folder}/${named}.zip`) : null;
  if (first) return { buf: first, reads, lists: 0 };
  const listed = (await archive.list(`gtfs/archive/${folder}/`)).filter(o => o.key.endsWith('.zip') && o.key !== `gtfs/archive/${folder}/${named}.zip`)
    .sort((a, b) => Number(b.lastModified ?? 0) - Number(a.lastModified ?? 0));
  for (const o of cutList(listed, NEWEST_LOOKED_AT).rows) { const buf = await read(o.key); if (buf) return { buf, reads, lists: 1 }; }
  return null;
}

const agencyConfigs = () => new Map((JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: IndexAgency[] }).agencies.map(a => [a.slug, a]));
const shortHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12);
/** The code that works an entry out, so a fix there makes every entry again instead of leaving the old ones for up to two weeks. */
const TABLE_CODE = ['pipeline/serviceDateTable.ts', 'pipeline/frequencyTemplates.ts', 'pipeline/service-days/days.ts', 'shared/serviceDates.ts'];
export const tableCode = (read = (file: string) => readFileSync(file, 'utf8')) => shortHash(TABLE_CODE.map(read).join('\n'));
/** What an entry holds for: the timetables, the dates read, the agency's settings the table reads, and the code. Any of them changing makes it again. */
export function madeFromOf(feeds: readonly string[] | null, read: DatesSource['read'], a: Partial<AgencyFeedConfig> | undefined, code: string): string {
  const settings = [...SETTINGS_READ, 'supplementalFeedUrls', 'supplementalIdPrefixes'].map(k => (a as Record<string, unknown> | undefined)?.[k] ?? null);
  return [...(feeds ?? []), ...DAY_TYPES.map(d => read[d] ?? ''), shortHash(JSON.stringify(settings)), code].join(' ');
}
const yesterday = (today: string) => ymdOf(dayNumber(today) - 1);
const utcToday = () => ymdOf(Math.floor(Date.now() / 86400000));

/**
 * The earlier table's entries still made from the same timetable and dates, moved on to start `from`; one with no date left is dropped.
 * Kept dates don't go stale: each says what one calendar date runs in the timetable Atlas still shows. They run out 28 days after the day
 * they were made, and from the next day Atlas can't tell. A new timetable, setting or table code drops them at once.
 */
function carried(from: string, agencies: DatesFrom['agencies'], earlier: ServiceDateTable | null): ServiceDateTable {
  const by = earlier ? dayNumber(from) - dayNumber(earlier.from) : 0;
  return { from, days: DAYS, agencies: Object.fromEntries(Object.entries(agencies).flatMap(([slug, s]) => {
    const had = earlier?.agencies[slug];
    if (!had || !s.feeds || had.madeFrom !== s.madeFrom) return [];
    const moved = datesFrom(had, by);
    return moved.dates.length ? [[slug, moved]] : [];
  })) };
}

/**
 * The release files' half: writes `fromFile`, and into the split files in `out` the live table's entries that still hold. `routes`
 * holds each agency's published file. Whatever goes wrong is said in the log and the job goes on.
 */
export async function carryServiceDates(out: string, routes: string, slugs: readonly string[], releaseId: string, earlier: () => Promise<ServiceDateTable | null>, { fromFile = DATES_FROM_FILE, today = utcToday(), log = console.log }: { fromFile?: string; today?: string; log?: (line: string) => void } = {}) {
  try {
    const agencies: DatesFrom['agencies'] = {}, configs = agencyConfigs(), code = tableCode();
    for (const slug of slugs) {
      const indexFile = join(out, splitPaths.timetableIndex(slug)), agencyFile = join(routes, `${slug}.json`);
      if (!existsSync(indexFile) || !existsSync(agencyFile)) continue;
      const { builtFrom } = JSON.parse(readFileSync(agencyFile, 'utf8')) as BuiltFile, index = JSON.parse(readFileSync(indexFile, 'utf8')) as TimetableIndex;
      const feeds = builtFrom?.feed ? [builtFrom.feed, ...(builtFrom.supplementalFeeds ?? [])] : null, read = readDates(index);
      agencies[slug] = { madeFrom: madeFromOf(feeds, read, configs.get(slug), code), feeds, read, routes: index.routes.map(r => [r[0], r[1]]) };
    }
    mkdirSync(dirname(fromFile), { recursive: true });
    writeFileSync(fromFile, JSON.stringify({ releaseId, agencies } satisfies DatesFrom));
    const table = carried(yesterday(today), agencies, await earlier()), kept = Object.keys(table.agencies).length;
    // Written with none kept too: the file already there could hold dates made from an older timetable.
    writeFileSync(join(out, splitPaths.serviceDates), JSON.stringify(table));
    log(`Service dates: ${kept} of ${Object.keys(agencies).length} agencies' carried over from the live release.`);
    return { kept, of: Object.keys(agencies).length };
  } catch (e) { log(`::warning::Service dates: none carried over (${(e as Error).message}).`); return null; }
}

/**
 * The table's own step: the entries that still hold, and the rest made from the archive. An agency whose archive can't be read, or
 * that the time doesn't reach, keeps the entry it had; one with none has no dates, and answers say Atlas can't tell what runs today.
 */
export async function makeServiceDates({ agencies: from }: DatesFrom, earlier: ServiceDateTable | null, maxMs: number, archive: Archive = r2Archive, today = utcToday(), config = agencyConfigs()) {
  const start = yesterday(today), table = carried(start, from, earlier);
  const failed: Record<string, string> = {}, used = { made: 0, archiveReads: 0, archiveLists: 0 };
  // Agencies with no dates first, then those with the fewest left.
  const left = (slug: string) => table.agencies[slug]?.dates.length ?? 0;
  const todo = Object.keys(from).filter(slug => left(slug) <= REMAKE_AT).sort((a, b) => left(a) - left(b));
  let late = false;
  const work = runWithConcurrency(todo.map(slug => async () => {
    if (late) return;
    const source = from[slug], a = config.get(slug);
    // Every timetable it was built from must be named: with NJ Transit's trains missing, a day with only trains would read as no service.
    if (!a || source.feeds?.length !== 1 + (a.supplementalFeedUrls?.length ?? 0)) { failed[slug] = NOT_NAMED; return; }
    try {
      const zips: Buffer[] = [];
      for (const [i, key] of source.feeds.entries()) {
        const found = await zipOf(archive, i ? supplementalArchiveStem(slug, i - 1) : slug, key, i ? a.lastSupplementalFeeds?.[i - 1]?.rawArchiveKey : a.lastRawArchiveKey);
        if (!found) { failed[slug] = !i && pinned(a) ? PINNED : 'the timetable it was built from is not in the archive'; return; }
        used.archiveReads += found.reads; used.archiveLists += found.lists;
        zips.push(found.buf);
      }
      const entry = await agencyServiceDates(zips, a, source.read, start, DAYS, source.routes);
      if (late) return;
      table.agencies[slug] = { madeFrom: source.madeFrom, ...entry };
      used.made++;
    } catch (e) { if (!late) failed[slug] = `failed: ${(e as Error).message}`; }
  }), AT_ONCE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>(stop => { timer = setTimeout(() => { late = true; stop(); }, maxMs); })]);
  clearTimeout(timer);
  if (late) for (const slug of todo) if (!failed[slug] && left(slug) <= REMAKE_AT) failed[slug] = OUT_OF_TIME;
  const none = Object.keys(failed).filter(slug => !table.agencies[slug]), without = none.length;
  // A file that can't be read is a fault though yesterday's dates still hold: a broken archive would otherwise show only once they run out.
  const faults = Object.keys(failed).filter(slug => !NOT_A_FAULT.includes(failed[slug]) && (failed[slug] !== OUT_OF_TIME || !table.agencies[slug])).length;
  return { table, report: { agencies: Object.keys(table.agencies).length, ...used, keptOld: Object.keys(failed).length - without, without, faults, late }, failed };
}

/** The table's step as the workflows run it: makes and sends it, says in the log what is missing and why, and never throws. */
export async function sendServiceDates(from: DatesFrom | null, earlier: () => Promise<ServiceDateTable | null>, send: (text: string) => Promise<void>, maxMs: number, { archive, today, log = console.log }: { archive?: Archive; today?: string; log?: (line: string) => void } = {}) {
  if (!from) { log('::warning::Service dates: no table this time (the release files step wrote nothing to make it from).'); return null; }
  try {
    const { table, report, failed } = await makeServiceDates(from, await earlier(), maxMs, archive, today);
    const reasons = new Map<string, string[]>();
    for (const [slug, why] of Object.entries(failed)) (reasons.get(why) ?? reasons.set(why, []).get(why)!).push(slug);
    for (const [why, named] of reasons) log(`::warning::Service dates: ${named.length} agencies not made, ${why}: ${named.sort().join(', ')}`);
    const text = JSON.stringify(table);
    if (report.agencies) await send(text);
    log(`${report.agencies ? '' : '::warning::'}Service dates: ${report.agencies ? 'sent' : 'no table this time'}. ${JSON.stringify({ ...report, bytes: Buffer.byteLength(text) })}`);
    return report;
  } catch (e) { log(`::warning::Service dates: no table this time (${(e as Error).message}).`); return null; }
}
