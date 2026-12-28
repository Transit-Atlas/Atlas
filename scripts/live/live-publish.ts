/**
 * Publish the Live report data as static JSON, so the route and agency pages work on Vercel without any Live endpoint.
 *   npx tsx scripts/live/live-publish.ts ttc            write ../_live-data/publish/atlas/live/ttc/*.json (no upload)
 *   npx tsx scripts/live/live-publish.ts ttc --upload   also upload them to R2 under atlas/live/ttc/ (that prefix only)
 *   ... --previous <dir>   the files published now (live-published-files.ts): each route keeps its published trend weeks (CIV-5237)
 * Each file is exactly what the local API answers (local-api/live-dashboard.ts, live-agency.ts), so dev and the
 * published pages read the same thing. manifest.json holds when the data was built and which weeks it covers.
 */
import '../../shared/count-reads.mjs';
import '../../pipeline/loadEnv.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import dashboard from '../../local-api/live-dashboard';
import agencyApi from '../../local-api/live-agency';
import { livePublishedRoutes } from '../../shared/livePollingConfig';
import { LIVE_ANALYSE_ALL_ROUTES } from '../../shared/rules/live';
import type { AgencySummary } from '../../shared/liveAgency';
import { mergeTrend, publishedTrend, type LiveTrendWeek, type LiveV3 } from '../../shared/liveDashboard';
import { assertKnownFlags } from '../../pipeline/cliFlags';

assertKnownFlags(process.argv.slice(2), { '--upload': 'flag', '--previous': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const args = process.argv.slice(2);
const agency = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--previous') ?? 'ttc';
const upload = args.includes('--upload');
const previousDir = args.includes('--previous') ? args[args.indexOf('--previous') + 1] : null;
/** CIV-5237: the route file published now, for its trend; none on a first publish or without --previous. */
const savedTrend = (route: string): LiveTrendWeek[] | undefined => {
  const f = previousDir && join(previousDir, `${route}.json`);
  if (!f || !existsSync(f)) return undefined;
  // A copy that doesn't parse stops the report (CIV-7821): building without it would drop the route's older weeks.
  return publishedTrend(JSON.parse(readFileSync(f, 'utf8')));
};
if (!/^[a-z0-9-]+$/.test(agency)) throw new Error(`live:publish: bad agency "${agency}"`);
const PREFIX = `atlas/live/${agency}/`;
const outDir = resolve(process.env.LIVE_DATA ?? '../_live-data', 'publish', PREFIX);
mkdirSync(outDir, { recursive: true });

const answer = async (api: { fetch: (r: Request) => Promise<Response> }, query: string) => (await api.fetch(new Request(`http://localhost/${query}`))).json();

const files: Array<{ name: string; body: unknown }> = [];
const agencyBody = await answer(agencyApi, `?agency=${agency}`) as { status: string; summary?: AgencySummary };
if (agencyBody.status !== 'ready' || !agencyBody.summary) throw new Error(`live:publish: no agency summary for ${agency} (${agencyBody.status}). Run npm run live:analyze first.`);
// CIV-5246: every route Live analyses, not only its polled ones (the shared list, never retyped). CIV-5248: an agency whose
// weekly analysis covers every route (LIVE_ANALYSE_ALL_ROUTES, the TTC) also publishes every route its summary ranks or holds.
const summaryRoutes = LIVE_ANALYSE_ALL_ROUTES.includes(agency) ? [...agencyBody.summary.routes.map(r => r.route), ...agencyBody.summary.held.map(h => h.route)] : [];
const published: string[] = [];
for (const route of [...new Set([...livePublishedRoutes(agency), ...summaryRoutes])]) {
  const body = await answer(dashboard, `?agency=${agency}&route=${encodeURIComponent(route)}`) as { status: string };
  // Ready routes and held routes (their page says why); a route with no analysis gets no file, so its page says "no route".
  if (body.status !== 'ready' && body.status !== 'held') continue;
  // CIV-5237: the trend keeps every published week and adds this run's. A route held by hand has no v3, and keeps its weeks beside its
  // reason, or the upload would refuse the whole report for losing them (CIV-6241).
  const file = body as { v3?: LiveV3; trend?: LiveTrendWeek[] };
  const trend = mergeTrend(savedTrend(route), file.v3?.trend);
  if (trend) (file.v3 ?? file).trend = trend; else delete file.v3?.trend;
  files.push({ name: `${route}.json`, body });
  published.push(route);
}
files.push({ name: 'agency.json', body: agencyBody });
const w = agencyBody.summary.weekly;
files.push({
  name: 'manifest.json',
  body: {
    schema: 1, agency, generatedAt: agencyBody.summary.generatedAt, publishedAt: new Date().toISOString(),
    thisWeek: w ? { from: w.thisWeek.dates[0], to: w.thisWeek.dates.at(-1) } : null,
    lastWeek: w ? { from: w.lastWeek.dates[0], to: w.lastWeek.dates.at(-1) } : null,
    routes: published,
  },
});

for (const f of files) writeFileSync(join(outDir, f.name), JSON.stringify(f.body));
console.log(`live:publish: wrote ${files.length} files to ${outDir} (routes ${published.join(', ')})`);

if (upload) {
  const { r2PutFile } = await import('../../pipeline/r2');
  for (const f of files) {
    const key = `${PREFIX}${f.name}`;
    if (!key.startsWith('atlas/live/')) throw new Error(`live:publish: refusing key ${key}`);
    await r2PutFile(key, join(outDir, f.name), 'application/json', { cacheControl: 'public, max-age=300' });
    console.log(`  uploaded ${key}`);
  }
}
