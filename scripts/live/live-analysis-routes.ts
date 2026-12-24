#!/usr/bin/env npx tsx
/**
 * CIV-5248: every route Live's weekly analysis covers for an agency in LIVE_ANALYSE_ALL_ROUTES (the TTC): the routes in its
 * timetable (route_short_name in each folder's routes.txt) that the archive holds positions for (<route>-<date>.jsonl),
 * in route-number order, one per line. live-analyze.sh reads it.
 *   npx tsx scripts/live/live-analysis-routes.ts --archive <dir> --gtfs <folder>[,<folder>...]
 *   npx tsx scripts/live/live-analysis-routes.ts --followed   the core TTC routes (LIVE_TTC_FOLLOWED_ROUTES, kept for
 *     this gate since CIV-6088; no longer the map's routes), whose failure still fails the run
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from '../../pipeline/parseGtfs';
import { LIVE_TTC_FOLLOWED_ROUTES } from '../../shared/rules/live';

if (process.argv.includes('--followed')) { console.log(LIVE_TTC_FOLLOWED_ROUTES.join('\n')); process.exit(0); }

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const archive = arg('archive'), gtfs = arg('gtfs');
if (!archive || !gtfs) { console.error('usage: live-analysis-routes.ts --archive <dir> --gtfs <folder>[,<folder>...]'); process.exit(1); }
const scheduled = new Set<string>();
for (const dir of gtfs.split(',')) {
  const rows = parseCsv<Record<string, string>>(readFileSync(join(dir, 'routes.txt'), 'utf8'));
  for (const r of rows) if (r.route_short_name) scheduled.add(r.route_short_name.trim());
}
const archived = new Set(readdirSync(archive).map(f => f.match(/^(.+)-\d{4}-\d{2}-\d{2}\.jsonl$/)?.[1]).filter((r): r is string => !!r && /^[A-Za-z0-9]+$/.test(r)));
const routes = [...archived].filter(r => scheduled.has(r)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
if (!routes.length) { console.error('live-analysis-routes: no route is both in the timetable and the archive'); process.exit(1); }
console.log(routes.join('\n'));
