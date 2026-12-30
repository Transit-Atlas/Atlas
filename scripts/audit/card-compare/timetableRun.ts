/** CIV-7307: one agency's changed lines of card-compare --timetable, against the zip its files were built from. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ADJUSTED, adjustedRoutes, builtZip, type Config } from '../card-timetable/agency';
import { changedLines, judgeChanges, notChecked, type Changes } from '../card-timetable/changes';
import { readCheckFeed } from '../card-timetable/gtfs';
import type { CardLine } from '../card-timetable/judge';

interface Claims { lines: CardLine[]; routeIds: string[] }

interface AgencyRun {
  root: string;
  slug: string;
  /** Each side's claims file and data folder. */
  before: { claims: string; data: string };
  after: { claims: string; data: string };
  /** A folder of <slug>.zip, or undefined for the archive (needs the R2 keys). */
  zips?: string;
  /** The release's date, YYYYMMDD. */
  releaseDate: string;
}

export async function timetableAgency(report: Changes, run: AgencyRun): Promise<void> {
  const claims = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Claims;
  const before = claims(run.before.claims), after = claims(run.after.claims);
  const changed = changedLines(before.lines, after.lines);
  if (!changed.length) return;
  const skip = (reason: string) => notChecked(report, run.slug, changed, reason);
  const config = JSON.parse(readFileSync(join(run.root, 'config/agencies', `${run.slug}.json`), 'utf8')) as Config;
  if (ADJUSTED.some(k => config[k] != null)) return skip('the build adjusts this feed (agency settings)');
  const builtFrom = (dir: string) => (JSON.parse(readFileSync(join(dir, `${run.slug}.json`), 'utf8')) as { builtFrom?: { feed?: string } }).builtFrom?.feed;
  const feedKey = builtFrom(run.after.data);
  if (!feedKey) return skip('the built file does not name its timetable');
  if (builtFrom(run.before.data) !== feedKey) return skip('the two sides were built from different timetables');
  const zip = await builtZip(config, feedKey, run.zips);
  if (typeof zip === 'string') return skip(zip);
  const stops = changed.flatMap(c => [c.before?.stop, c.after?.stop, ...c.before?.cardStops ?? [], ...c.after?.cardStops ?? []]).filter((s): s is string => !!s);
  const feed = await readCheckFeed(zip, new Set(stops));
  const timetable = { feed, releaseDate: run.releaseDate, publishedRouteIds: new Set([...before.routeIds, ...after.routeIds]) };
  const rewritten = adjustedRoutes(config);
  const isRewritten = (c: (typeof changed)[number]) => rewritten.has((c.after ?? c.before)!.route);
  notChecked(report, run.slug, changed.filter(isRewritten), 'the build rewrites this route (agency settings)');
  judgeChanges(report, run.slug, timetable, changed.filter(c => !isRewritten(c)));
}
