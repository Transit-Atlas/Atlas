#!/usr/bin/env npx tsx
/**
 * CIV-7187: every route card line (day, part of the day) of the live release against the timetable it was built from, read
 * with this check's own GTFS reader (scripts/audit/card-timetable/). Report only: it never holds a release. Read-only.
 *
 *   npx tsx scripts/audit/card-timetable.ts [--agencies a,b] [--shard 0/8] [--out <dir>] [--zips <dir of slug.zip>]
 *   npx tsx scripts/audit/card-timetable.ts --merge <dir of shard outputs> [--out <dir>]
 *
 * With R2 keys (the workflow) files and the archived zips are read through the R2 API; without them the public address is
 * read and --zips is needed.
 * The only pipeline imports here fetch files and name the archived zip (its content key); neither reads a timetable. The
 * card being checked comes from card-timetable/lines.ts and every expected figure from card-timetable/judge.ts.
 * Logs are public, so they carry counts only; the full list goes to <out>/lines.csv.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { R2_PUBLIC_URL } from '../../shared/config.js';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse.js';
import { releaseAgenciesPrefix } from '../../shared/rules/paths.js';
import { agencyShowsPublicly, type ShowsEntry } from '../../shared/agencyShows.js';
import { r2Get, r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.js';
import { zipContentKey } from '../../pipeline/feedPeek.js';
import { arg } from '../lib/cliArg';
import { readCheckFeed } from './card-timetable/gtfs';
import { judge, type CardLine } from './card-timetable/judge';
import { cardLines } from './card-timetable/lines';
import { emptyReport, addLine, mergeReports, summaryText, toCsv, brokenRun, type Report } from './card-timetable/report';

type Config = ShowsEntry & { slug: string; lastRawArchiveKey?: string } & Record<string, unknown>;
/** Settings under which the build reads more, or other, than the one archived zip: not checked rather than guessed. */
const ADJUSTED = ['supplementalFeedUrls', 'preprocess', 'stopTimeFixes', 'tripSplits', 'stopIdsFromCodes'];
/** The route numbers the build rewrites: only their lines go unchecked. */
const adjustedRoutes = (config: Config) => new Set([...(config.joinSplitTripRoutes as string[] | undefined ?? []), ...(config.routeSplits as { routeShortName: string }[] | undefined ?? []).map(r => r.routeShortName)]);
/** How many archived zips are tried, newest first, to find the one the release was built from. */
const ZIPS_TRIED = 8;

const out = resolve(arg('--out') ?? 'tmp/card-timetable');
const zips = arg('--zips');
const hasKeys = !!(process.env.R2_ACCESS_KEY_ID && process.env.R2_BUCKET_NAME);

async function getJson<T>(key: string): Promise<T | null> {
  if (hasKeys) { const text = await r2Get(key); return text ? JSON.parse(text) as T : null; }
  const res = await fetch(`${process.env.R2_PUBLIC_URL || R2_PUBLIC_URL}/${key}`, { signal: AbortSignal.timeout(120000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json() as T;
}

/** The archived zip whose content key the published file names, or why there is none. */
async function builtZip(config: Config, feed: string): Promise<Buffer | string> {
  if (zips) {
    const path = join(zips, `${config.slug}.zip`);
    if (!existsSync(path)) return 'no zip given for this agency';
    const body = readFileSync(path);
    return zipContentKey(body) === feed ? body : 'the zip is not the one the release was built from';
  }
  const prefix = `gtfs/archive/${config.slug}/`;
  const objects = (await r2ListArchiveObjects(prefix)).filter(o => o.key.endsWith('.zip'))
    .sort((a, b) => Number(new Date(b.lastModified ?? 0)) - Number(new Date(a.lastModified ?? 0)));
  const keys = [...new Set([...(config.lastRawArchiveKey ? [`${prefix}${config.lastRawArchiveKey}.zip`] : []), ...objects.map(o => o.key)])];
  for (const key of keys.filter(k => objects.some(o => o.key === k)).slice(0, ZIPS_TRIED)) {
    const body = await r2GetArchiveBuffer(key);
    if (body && zipContentKey(body) === feed) return body;
  }
  return 'the zip the release was built from was not found in the archive';
}

interface Published { features: GeoJSON.Feature[]; builtFrom?: { feed?: string } }

async function checkAgency(config: Config, pointer: AgencyFilePointer & { generatedAt: string }, report: Report): Promise<void> {
  const data = await getJson<Published>(agencyFileKey(pointer, config.slug));
  if (!data?.features) { report.agenciesSkipped['no published file'] = (report.agenciesSkipped['no published file'] ?? 0) + 1; report.unread++; return; }
  const lines = cardLines(data.features);
  const all = (reason: string) => { for (const line of lines) addLine(report, config.slug, line, { verdict: 'notChecked', reason }); };
  if (ADJUSTED.some(k => config[k] != null)) return all('the build adjusts this feed (agency settings)');
  if (!data.builtFrom?.feed) { report.unread++; return all('the published file does not name its feed'); }
  const zip = await builtZip(config, data.builtFrom.feed);
  if (typeof zip === 'string') { report.unread++; return all(zip); }
  const feed = await readCheckFeed(zip, new Set(lines.map(l => l.stop).filter((s): s is string => !!s)));
  const timetable = { feed, releaseDate: pointer.generatedAt.slice(0, 10).replace(/-/g, ''), publishedRouteIds: new Set(lines.map((l: CardLine) => l.routeId)) };
  const rewritten = adjustedRoutes(config);
  for (const line of lines) addLine(report, config.slug, line, rewritten.has(line.route) ? { verdict: 'notChecked', reason: 'the build rewrites this route (agency settings)' } : judge(timetable, line));
  report.agenciesChecked++;
}

function write(report: Report) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'report.json'), JSON.stringify(report));
  writeFileSync(join(out, 'lines.csv'), toCsv(report));
  const text = summaryText(report);
  writeFileSync(join(out, 'summary.md'), text);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

/** Writes the whole run's report, and fails after it where the run read too little: no report is then kept for the release. */
function finish(report: Report) {
  write(report);
  const broken = brokenRun(report);
  if (broken) throw new Error(broken);
}

async function main() {
  const merge = arg('--merge');
  if (merge) {
    const parts = readdirSync(merge, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('report.json'))
      .map(f => JSON.parse(readFileSync(join(merge, f), 'utf8')) as Report);
    const expected = Number(arg('--parts') ?? parts.length);
    if (!parts.length || parts.length !== expected) throw new Error(`${parts.length} of ${expected} parts to merge; a partial count would read as fewer disagreements.`);
    finish(mergeReports(parts));
    return;
  }
  const releaseKey = await getJson<AgencyFilePointer & { generatedAt: string }>('atlas/release.json');
  if (!releaseKey?.releaseId) throw new Error('No release id in atlas/release.json');
  const pointer = { ...releaseKey, agencyPrefix: releaseAgenciesPrefix(releaseKey.releaseId) };
  const configs = readdirSync('config/agencies').filter(f => f.endsWith('.json')).sort()
    .map(f => JSON.parse(readFileSync(join('config/agencies', f), 'utf8')) as Config).filter(a => agencyShowsPublicly(a));
  const only = new Set((arg('--agencies') ?? '').split(',').filter(Boolean));
  const [part, of] = (arg('--shard') ?? '0/1').split('/').map(Number);
  if (!(of >= 1 && part >= 0 && part < of)) throw new Error('--shard is <part>/<parts>, parts counted from 0');
  const mine = configs.filter(a => !only.size || only.has(a.slug)).filter((_, i) => i % of === part);
  if (!mine.length) throw new Error('No agency to check.');
  const report = emptyReport(pointer.releaseId, pointer.generatedAt);
  report.agencies = mine.length;
  for (const [i, config] of mine.entries()) {
    // Errors can name an agency's files, so only their number is logged; the list carries what they said.
    try { await checkAgency(config, pointer, report); }
    catch (error) { report.errors.push({ agency: config.slug, message: error instanceof Error ? error.message : String(error) }); }
    if ((i + 1) % 25 === 0) console.log(`${i + 1} of ${mine.length} agencies read`);
  }
  // One part of a split run is judged with the rest, at the merge.
  if (of > 1) write(report);
  else finish(report);
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
