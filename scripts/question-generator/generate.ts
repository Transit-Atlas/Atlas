/**
 * CIV-6875 (Ryan, 2026-12-22: "And I wonder if we should come up with some kind of MCP test question generator", picked 1): draws
 * agencies, routes, stops and hours at random, fills Strategy's 20 templates, and works each answer out from the agency's own
 * timetable, so a wrong Atlas figure shows. Testing asks them beside the QUESTIONS.md bank, never instead of it.
 *
 *   npx tsx scripts/question-generator/generate.ts <out prefix> [--n 40] [--seed 1] [--agencies ttc,go] [--zips DIR]
 *     <out prefix>.md             the questions with their answers, for the grader
 *     <out prefix>.json           everything saved with each question (counts, waits, every time, seed, feed date)
 *     <out prefix>-questions.txt  one question a line (mcp/run-round.py reads it)
 *     <out prefix>.ids.json       their IDs in the same order (not bank IDs, so the bank's tally never counts them)
 *   --zips DIR  read <DIR>/<slug>.zip instead of the archive (a local check; the archive needs the R2 keys, so rounds run in
 *               the mcp-question-generator workflow)
 *
 * Read-only: it reads the live release and the raw feed archive, and writes only the files above.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { seededRandom } from '../../shared/seededRandom';
import { agencyTodayYmd, isAgencyFeedExpired } from '../../shared/feedAvailability';
import { parseGtfsZip } from '../../pipeline/parseGtfs';
import * as data from '../../mcp/atlasData';
import { useCurrentRelease } from '../../mcp/currentRelease';
import { addDays, readFeed, tripCountOn, weekday } from './feed';
import { atlasTrips, matchWeek, MIN_AGREEMENT, TEMPORARY_WEEKS, WEEKS_AHEAD } from './matchWeek';
import { countDrops, gradedFeedEnd, gradingNotes, planRound, type Question } from './round';
import { SCHOOL, type Ctx } from './kit';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { n: { type: 'string', default: '40' }, seed: { type: 'string' }, agencies: { type: 'string' }, zips: { type: 'string' } } });
const prefix = positionals[0], n = Number(values.n), seed = Number(values.seed ?? Date.now() % 2 ** 31);
if (!prefix || !(n > 0) || !Number.isInteger(seed)) { console.error('usage: generate.ts <out prefix> [--n 40] [--seed 1] [--agencies ttc,go] [--zips DIR]'); process.exit(2); }

type IndexAgency = { slug: string; lastRawArchiveKey?: string | null; lastRefreshedAt?: string | null; lastFeedExpiry?: string | null; supplementalFeedUrls?: string[]; onDemandRoutes?: unknown };
const own = new Map((JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: IndexAgency[] }).agencies.map(a => [a.slug, a]));

/** The zip behind the live release, or why it can't be told. */
async function zipOf(a: { slug: string; lastRefreshedAt?: string | null; lastFeedExpiry?: string | null }): Promise<{ zip: Buffer; key: string } | string> {
  if (values.zips) {
    const file = join(values.zips, `${a.slug}.zip`);
    return existsSync(file) ? { zip: readFileSync(file), key: `local ${a.slug}.zip` } : 'no local zip';
  }
  const mine = own.get(a.slug);
  if (!mine?.lastRawArchiveKey) return 'no archived timetable named';
  // The agency list can be a refresh ahead of the release: then its archive key is not the timetable people see.
  if (mine.lastRefreshedAt !== a.lastRefreshedAt || mine.lastFeedExpiry !== a.lastFeedExpiry) return 'refreshed since the live release';
  await import('../../pipeline/loadEnv');
  const { r2GetArchiveBuffer } = await import('../../pipeline/r2');
  const zip = await r2GetArchiveBuffer(`gtfs/archive/${a.slug}/${mine.lastRawArchiveKey}.zip`);
  return zip ? { zip, key: mine.lastRawArchiveKey } : 'archived timetable missing';
}

await useCurrentRelease();
const store = data.currentStore(), random = seededRandom(seed);
const only = values.agencies?.split(',').map(s => s.trim());
const agencies = (await data.availableAgencies()).filter(a => (only ? only.includes(a.slug) : true) && !isAgencyFeedExpired(a));
const sizes = new Map(((await store.index?.()) ?? []).map(a => [a.slug, a.days.Weekday?.length ?? 0]));
const plan = planRound(agencies.map(a => ({ slug: a.slug, size: sizes.get(a.slug) ?? 0 })), n, random);
const skipped: Array<{ slug: string; why: string }> = [], questions: Question[] = [], drops = countDrops();

for await (const slug of plan.agencies()) {
  const a = agencies.find(x => x.slug === slug)!;
  const skip = (why: string) => { skipped.push({ slug, why }); console.log(`${slug}: skipped, ${why}`); };
  if (own.get(slug)?.supplementalFeedUrls?.length) { skip('more than one feed'); continue; }
  const [got, index] = await Promise.all([zipOf(a), store.timetableIndex?.(slug) ?? null]);
  if (typeof got === 'string') { skip(got); continue; }
  if (!index) { skip('no timetable in the live release'); continue; }
  const gtfs = await parseGtfsZip(got.zip.buffer.slice(got.zip.byteOffset, got.zip.byteOffset + got.zip.byteLength) as ArrayBuffer, undefined, { agencySlug: slug }).catch((e: Error) => e);
  if (gtfs instanceof Error) { skip(`unreadable: ${gtfs.message}`); continue; }
  const inFeed = gtfs.trips.length > 0, operators = gtfs.agencies?.length ?? 1;
  const today = agencyTodayYmd(a), feed = readFeed(gtfs, addDays(today, -7 * (TEMPORARY_WEEKS + 1)), addDays(today, 7 * (WEEKS_AHEAD + 1))), week = matchWeek(feed, index, today);
  // Bangor and Amarillo time only their main stops: a trip with a blank time can't be checked from the feed alone (readFeed).
  if (inFeed && !feed.routes.length) { skip('its timetable leaves times blank at some stops on every route'); continue; }
  if (!week || week.agreement < MIN_AGREEMENT) { skip(`trip counts agree with the live release on ${Math.round((week?.agreement ?? 0) * 100)}% of routes`); continue; }
  const listed = new Set(index.routes.map(r => r[1]));
  const atlas = atlasTrips(index);
  /** A route's trips on the dates a key was read, beside the live release's own count. */
  const differ = (route: string, dates: readonly string[]): Question['atlasTripCounts'] => {
    const r = feed.routes.find(x => x.name === route), seen = new Map<string, Question['atlasTripCounts'][number]>();
    for (const d of r ? dates : []) { const day = ({ 0: 'Sunday', 6: 'Saturday' } as Record<number, string>)[weekday(d)] ?? 'Weekday', n = tripCountOn(feed, r!.trips, d), a = atlas.get(`${route}|${day}`) ?? 0; if (n !== a && !seen.has(day)) seen.set(day, { route, day, feed: n, atlas: a }); }
    return [...seen.values()];
  };
  const ctx: Ctx = { agency: a.name, feed, today, dates: week.dates, random, routes: feed.routes.filter(r => listed.has(r.name) && !SCHOOL.test(`${r.name} ${r.longName}`)) };
  for (const t of plan.templatesFor(slug)) {
    ctx.drop = why => drops.add(t.id, why);
    const got1 = t.draw(ctx);
    if (!got1 || (got1.route && questions.some(q => q.slug === slug && q.route === got1.route))) continue;
    const q: Question = {
      id: `G${seed}-${questions.length + 1}`, template: t.id, templateName: t.name, agency: a.name, slug, feed: got.key, feedEnds: gradedFeedEnd(a, today), seed, ...got1,
      // A route whose trip count differs from Atlas's is where a wrong figure is likeliest: the grader sees both.
      atlasTripCounts: got1.criteria.dates.length ? [...new Set([...(got1.route ? [got1.route] : []), ...got1.reads.flatMap(x => x.routes ?? [])])].flatMap(x => differ(x, got1.criteria.dates)) : week.disagree.filter(d => d.route === got1.route),
      notes: [`Timetable copy ${got.key}`, ...(operators > 1 ? [`its feed holds ${operators} operators, and Atlas may show only some`] : [])],
    };
    questions.push(q);
    console.log(`${q.id} ${t.id} ${slug}: ${q.question}`);
    if (!plan.took(slug, t.id)) break;
  }
  if (plan.done()) break;
}

const missing = plan.missing();
writeFileSync(`${prefix}.json`, `${JSON.stringify({ seed, missing, skipped, drops: [...drops.all].map(([template, whys]) => ({ template, why: Object.fromEntries(whys) })), questions }, null, 1)}\n`);
writeFileSync(`${prefix}-questions.txt`, `${questions.map(q => q.question).join('\n')}\n`);
writeFileSync(`${prefix}.ids.json`, `${JSON.stringify(questions.map(q => q.id))}\n`);
writeFileSync(`${prefix}.md`, gradingNotes(questions, { seed, missing, skipped, drops: drops.all }));
console.log(`${questions.length} of ${n} questions, ${skipped.length} agencies skipped${missing.length ? `, none drawn for ${missing.join(', ')}` : ''}: ${prefix}.md`);
process.exit(0);
