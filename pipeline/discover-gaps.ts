#!/usr/bin/env npx tsx
/**
 * discover-gaps.ts — list the agencies in Canada and the US with a current public timetable that Atlas doesn't carry.
 *
 * Reads the Mobility Database's feed list and the US National Transit Database (its yearly rides and the timetable address
 * each agency gives), matches both against config/agencies by address, id and name (agencyGaps.ts, CIV-7360), opens each
 * leftover file, and writes those still running, busiest first, to tmp/gap-candidates.json. It adds no agency.
 *
 * Usage:
 *   npx tsx pipeline/discover-gaps.ts
 *   npx tsx pipeline/discover-gaps.ts --region Ontario --show 30
 *   npx tsx pipeline/discover-gaps.ts --ruled-out <path>   (agencies left off for good, with the reason)
 *   npx tsx pipeline/discover-gaps.ts --out <path>         (CIV-5834: the weekly job writes the list AGENCY_BACKLOG links to)
 *
 * The log has counts only, because the weekly job's log is public; --show N prints the first N names on your own machine.
 */
import '../shared/count-reads.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { readAgencyConfigs } from './agencyConfigFiles.js';
import { runWithConcurrency } from './utils.js';
import { dateToYmd } from '../shared/ymdDates.js';
import { byRidesThenTrips, enoughOpened, findGaps, gapNotes, readTimetable, type GapAgency, type GapConfig, type MdbFeed, type NtdLinkRow, type NtdServiceRow, type RuledOut, type TimetableRead } from './agencyGaps.js';
import { downloadFeedBuffer } from './downloadFeed.js';
import { fetchJsonWithRetry } from './fetchJsonRetry.js';
import { MDB_FILES_ORIGIN } from './mdbApi.js';
import { parseCsv } from './parseGtfs.js';

const FEEDS_CSV = `${MDB_FILES_ORIGIN}/feeds_v2.csv`;
const NTD_ORIGIN = 'https://data.transportation.gov/resource';
/** NTD "Service (by Mode and Time Period)" and "General Transit Feed Specification Weblinks". */
const NTD_SERVICE = `${NTD_ORIGIN}/wwdp-t4re.json`;
const NTD_LINKS = `${NTD_ORIGIN}/2u7n-ub22.json`;
const NTD_ROWS = 50_000;
/** Each list holds over a thousand rows; far fewer means it came back cut short, and a short list would read as "nothing missing". */
const FEWEST_ROWS = 800;

const DOWNLOADS_AT_ONCE = 6;
const DOWNLOAD_TIMEOUT_MS = 45_000;
const DOWNLOAD_MAX_BYTES = 60 * 1024 * 1024;
/** The second tries run one at a time, so they stop here and the weekly job (60 minutes) can still save its list. */
const RETRY_MINUTES = 20;

type ReadGap = GapAgency & { feed: string; notes: string[] } & TimetableRead;
type UnreadGap = GapAgency & { why: 'no address listed' | "the address didn't open" | "the file couldn't be read" | 'the timetable has ended or is empty'; ends?: string | null };

function parseArgs(args: string[]) {
  const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  return { region: value('--region')?.toLowerCase(), show: Number(value('--show') ?? 0), out: value('--out') ?? 'tmp/gap-candidates.json', ruledOut: value('--ruled-out') };
}

async function ntdRows<T>(url: string, query: Record<string, string>): Promise<T[]> {
  const rows = await fetchJsonWithRetry<T[]>(`${url}?${new URLSearchParams({ ...query, $limit: String(NTD_ROWS) })}`, { retries: 4, delayMs: i => 5_000 * (i + 1) });
  if (!rows || rows.length < FEWEST_ROWS) throw new Error(`The federal list ${url} came back with ${rows?.length ?? 'no'} rows; the old list is kept.`);
  return rows;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** The address answered, with something that can't be a timetable. */
const wrongAnswer = (error: unknown) => /too large|^not a zip/.test(messageOf(error));
/** A failure worth one more try on its own: a dropped or slow connection, or a certificate only curl accepts, never a refusal. */
const worthRetry = (error: unknown) => !/^HTTP /.test(messageOf(error)) && !wrongAnswer(error);

/** Open an agency's addresses in turn and keep the first with service ahead. A web page isn't asked for again (`waitsMs`): many of these addresses only ever serve one. */
async function openTimetable(gap: GapAgency, today: string, curl: boolean): Promise<{ read?: ReadGap; unread?: UnreadGap; retry: boolean }> {
  let ended: TimetableRead | null = null;
  let retry = false;
  let unreadable = false;
  for (const feed of gap.feeds) {
    let buf: Buffer;
    try {
      buf = await downloadFeedBuffer(feed, { maxBytes: DOWNLOAD_MAX_BYTES, timeoutMs: DOWNLOAD_TIMEOUT_MS, curl, waitsMs: [] });
    } catch (error) {
      retry ||= worthRetry(error);
      unreadable ||= wrongAnswer(error);
      continue;
    }
    try {
      const read = await readTimetable(buf, today);
      if (read.current) return { read: { ...gap, feed, notes: gapNotes(gap, feed, read, today), ...read }, retry: false };
      ended ??= read;
    } catch { unreadable = true; /* not a usable timetable: the next address may be */ }
  }
  const why = ended ? 'the timetable has ended or is empty' as const : unreadable ? "the file couldn't be read" as const : gap.feeds.length ? "the address didn't open" as const : 'no address listed' as const;
  return { unread: { ...gap, why, ...(ended ? { ends: ended.ends } : {}) }, retry };
}

async function main() {
  const { region, show, out, ruledOut: ruledOutPath } = parseArgs(process.argv.slice(2));
  const today = dateToYmd(new Date());
  const since = String(new Date().getFullYear() - 2);

  const [csv, service, links] = await Promise.all([
    downloadText(FEEDS_CSV),
    ntdRows<NtdServiceRow>(NTD_SERVICE, {
      $select: '_5_digit_ntd_id as ntd, agency, city, state, report_year as year, mode, sum(unlinked_passenger_trips_upt) as rides',
      $where: `time_period='Annual Total' AND report_year>='${since}'`,
      $group: 'ntd, agency, city, state, year, mode',
    }),
    ntdRows<NtdLinkRow>(NTD_LINKS, { $select: 'ntd_id, weblink' }),
  ]);
  // CIV-5850: through the shared CSV parser, so quoted fields, the BOM and padded values read as the pipeline reads them.
  const mdb = parseCsv<MdbFeed>(csv);
  if (mdb.length < FEWEST_ROWS) throw new Error(`The Mobility Database list came back with ${mdb.length} rows; the old list is kept.`);
  const configs = readAgencyConfigs(resolve('config/agencies')) as GapConfig[];
  const ruledOut = ruledOutPath ? JSON.parse(readFileSync(resolve(ruledOutPath), 'utf8')) as RuledOut[] : [];

  const found = findGaps({ configs, mdb, service, links, ruledOut });
  const gaps = region ? found.gaps.filter(g => g.region.toLowerCase().includes(region)) : found.gaps;
  console.log(`${gaps.length} agencies aren't in Atlas by address, id or name; opening their timetables.`);

  const opened = await runWithConcurrency(gaps.map(gap => () => openTimetable(gap, today, false)), DOWNLOADS_AT_ONCE);
  // One more try, one at a time, with curl: it blocks everything else while it runs, so never beside other downloads.
  const stopAt = Date.now() + RETRY_MINUTES * 60_000;
  let notRetried = 0;
  for (const [i, result] of opened.entries()) {
    if (!result.retry) continue;
    if (Date.now() < stopAt) opened[i] = await openTimetable(gaps[i], today, true); else notRetried++;
  }
  if (notRetried) console.log(`${notRetried} addresses weren't tried a second time: ${RETRY_MINUTES} minutes had passed.`);
  const unopened = opened.filter(o => o.unread?.why === "the address didn't open").length;
  const tried = gaps.filter(g => g.feeds.length).length;
  if (!enoughOpened(tried, unopened)) throw new Error(`${unopened} of ${tried} addresses didn't open; the old list is kept.`);

  const missing = opened.flatMap(o => (o.read ? [o.read] : [])).sort(byRidesThenTrips);
  const noUsableTimetable = opened.flatMap(o => (o.unread ? [o.unread] : [])).sort(byRidesThenTrips);
  const outPath = resolve(out);
  if (!existsSync(dirname(outPath))) mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify({ missing, noUsableTimetable, matchedByNameOnly: found.nameOnly, sharesAFile: found.sharesFile, onDemand: found.onDemand }, null, 1)}\n`);

  console.log(`${missing.length} have a current timetable, ${missing.filter(m => !m.notes.length).length} of them with nothing to check first.`);
  for (const why of new Set(noUsableTimetable.map(u => u.why))) console.log(`${noUsableTimetable.filter(u => u.why === why).length} left off: ${why}.`);
  console.log(`${found.nameOnly.length} counted as in Atlas by name alone (in the file, to check); ${found.ruledOut} ruled out by hand.`);
  console.log(`${found.sharesFile.length} give a file another agency on the list gives, ${found.onDemand.length} are named as on-demand service (both in the file); ${found.inactive} rows are marked inactive.`);
  for (const m of missing.slice(0, show)) console.log([m.ridesAYear ?? '-', m.weekdayTrips, m.name, m.place, m.notes.join('; ')].join(' | '));
}

async function downloadText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`CSV fetch failed: ${res.status}`);
  return res.text();
}

main().catch(e => { console.error(e); process.exit(1); });
