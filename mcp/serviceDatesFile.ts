/**
 * CIV-7507: builds service-dates.json for the release files the daily job makes (mcp/releaseMcpFiles.ts): what each agency runs
 * on yesterday's date and the next four weeks', from the archived timetable each agency file was built from. Reads the private
 * archive; writes only into the local folder it is given, which that job uploads.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { supplementalArchiveStem, type AgencyFeedConfig } from '../pipeline/agencyFeeds';
import { zipContentKey } from '../pipeline/feedPeek';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../pipeline/r2';
import { agencyServiceDates } from '../pipeline/serviceDateTable';
import { runWithConcurrency } from '../pipeline/utils';
import { dayNumber, ymdOf } from '../shared/dayNumbers';
import { ALL_DAYS, DAY_TYPES, type DayType } from '../shared/rules/days';
import type { ServiceDateTable } from '../shared/serviceDates';
import { splitPaths } from '../shared/mcpSplitStore';
import type { TimetableIndex } from '../shared/timetable';
import { cutList } from './listCut';

/** Yesterday (a service day runs past midnight), today and the next four weeks. */
const DAYS = 30;
/** Archived zips looked at for the one an agency's file was built from, newest first, when the index names none that match. */
const NEWEST_LOOKED_AT = 3;
const AT_ONCE = 4;
/** The time the whole table may take, so a slow archive never costs the rest of the release files their upload. */
const MAX_MINUTES = 20;

/** The private archive, as this file reads it; tests give their own. */
export interface Archive { read(key: string): Promise<Buffer | null>; list(prefix: string): Promise<Array<{ key: string; lastModified: Date | null }>> }
const r2Archive: Archive = { read: r2GetArchiveBuffer, list: r2ListArchiveObjects };

interface IndexAgency extends Partial<AgencyFeedConfig> { slug: string; lastRawArchiveKey?: string | null; lastSupplementalFeeds?: Array<{ rawArchiveKey?: string | null }> | null }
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

/**
 * Builds the table for the split files in `out` and writes it there. `routes` holds each agency's published file. `earlier`: the live
 * release's table, whose entries a new release keeps where the agency's timetable and read dates are the same. Returns what it read
 * and why any agency has no dates.
 */
export async function writeServiceDates(out: string, routes: string, slugs: readonly string[], earlier: ServiceDateTable | null = null, archive: Archive = r2Archive, today = ymdOf(Math.floor(Date.now() / 86400000)), maxMs = MAX_MINUTES * 60_000) {
  const agencies = new Map((JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: IndexAgency[] }).agencies.map(a => [a.slug, a]));
  const table: ServiceDateTable = { from: earlier?.from ?? ymdOf(dayNumber(today) - 1), days: DAYS, agencies: {} };
  const without: Record<string, string> = {}, used = { kept: 0, archiveReads: 0, archiveLists: 0 };
  let late = false;
  const work = runWithConcurrency(slugs.map(slug => async () => {
    if (late) return;
    const indexFile = join(out, splitPaths.timetableIndex(slug)), agencyFile = join(routes, `${slug}.json`);
    if (!existsSync(indexFile) || !existsSync(agencyFile)) { without[slug] = 'no published timetable'; return; }
    const { builtFrom } = JSON.parse(readFileSync(agencyFile, 'utf8')) as BuiltFile, a = agencies.get(slug);
    if (!builtFrom?.feed || !a) { without[slug] = 'its file does not name the timetable it was built from'; return; }
    try {
      const wanted = [builtFrom.feed, ...(builtFrom.supplementalFeeds ?? [])], zips: Buffer[] = [];
      const read = readDates(JSON.parse(readFileSync(indexFile, 'utf8')) as TimetableIndex);
      const madeFrom = [...wanted, ...DAY_TYPES.map(d => read[d] ?? '')].join(' '), had = earlier?.agencies[slug];
      if (had?.madeFrom === madeFrom) { table.agencies[slug] = had; used.kept++; return; }
      for (const [i, key] of wanted.entries()) {
        const found = await zipOf(archive, i ? supplementalArchiveStem(slug, i - 1) : slug, key, i ? a.lastSupplementalFeeds?.[i - 1]?.rawArchiveKey : a.lastRawArchiveKey);
        if (!found) { without[slug] = 'the timetable it was built from is not in the archive'; return; }
        used.archiveReads += found.reads; used.archiveLists += found.lists;
        zips.push(found.buf);
      }
      table.agencies[slug] = { madeFrom, ...await agencyServiceDates(zips, a, read, table.from, DAYS) };
    } catch (e) { without[slug] = `failed: ${(e as Error).message}`; }
  }), AT_ONCE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>(done => { timer = setTimeout(() => { late = true; done(); }, maxMs); })]);
  clearTimeout(timer);
  if (late) for (const slug of slugs) if (!table.agencies[slug]) without[slug] ??= 'the time allowed ran out';
  const text = JSON.stringify(table);
  writeFileSync(join(out, splitPaths.serviceDates), text);
  return { agencies: Object.keys(table.agencies).length, bytes: Buffer.byteLength(text), ...used, without };
}

/**
 * The table as the release job makes it: whatever goes wrong is said in the log and the job goes on. With no file, or an agency
 * missing from it, every answer about "now" says Atlas can't tell what runs today, and never gives the ordinary day as today's.
 */
export async function makeServiceDates(out: string, routes: string, slugs: readonly string[], earlier: () => Promise<ServiceDateTable | null>, { archive, log = console.log }: { archive?: Archive; log?: (line: string) => void } = {}) {
  if (!archive && !process.env.R2_ARCHIVE_BUCKET_NAME) { log('Service dates: R2_ARCHIVE_BUCKET_NAME not set, so none made.'); return null; }
  try {
    const { without, ...made } = await writeServiceDates(out, routes, slugs, await earlier(), archive);
    const reasons = new Map<string, string[]>();
    for (const [slug, why] of Object.entries(without)) (reasons.get(why) ?? reasons.set(why, []).get(why)!).push(slug);
    log(`Service dates: ${JSON.stringify(made)}.`);
    for (const [why, named] of reasons) log(`::warning::Service dates: ${named.length} agencies have none, ${why}: ${named.sort().join(', ')}`);
    return { ...made, without };
  } catch (e) { log(`::warning::Service dates: not made (${(e as Error).message}).`); return null; }
}
