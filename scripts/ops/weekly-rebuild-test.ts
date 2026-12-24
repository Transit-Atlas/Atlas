/**
 * CIV-6047: compares a dry-run rebuild of every agency with the live release, and adds the week to the report.
 *
 *   npx tsx scripts/ops/weekly-rebuild-test.ts --change=<dir> --work=<dir> --report=<file.md> [--json=<file.json>]
 *
 * --change holds the dry run's two artifacts (report/ and agencies/, as compare-dry-runs.ts reads them). The live
 * release's agency files are read from R2 with read-only keys into --work. Nothing is written to R2.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { r2Get } from '../../pipeline/r2';
import { RELEASE_POINTER_KEY, releaseAgenciesPrefix } from '../../shared/rules/paths';
import { compareSides, readSide, type GateReport } from '../audit/compare-dry-runs';
import { summarizeFeatures, type Summary } from '../audit/diff-period-figures';
import { endedBefore, readResult, resultLine, weekSection, withWeek } from './weeklyRebuildTest';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';

const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [changeDir, work, reportFile] = ['change', 'work', 'report'].map(name => {
  const value = arg(name);
  if (!value) throw new Error('Usage: npx tsx scripts/ops/weekly-rebuild-test.ts --change=<dir> --work=<dir> --report=<file.md> [--json=<file.json>]');
  return resolve(value);
});

const change = readSide(changeDir);
const outcomes = (change.report as GateReport | null)?.agencies;
if (!outcomes?.length || !change.agencies.size) throw new Error('The dry run left no report or no agency files, so there is nothing to compare.');

const { releaseId, agencyReuse } = JSON.parse(await r2Get(RELEASE_POINTER_KEY) ?? '{}') as Partial<AgencyFilePointer>;
if (!releaseId) throw new Error(`${RELEASE_POINTER_KEY} names no release.`);
const liveDir = join(work, 'live');
mkdirSync(join(liveDir, 'agencies'), { recursive: true });
const figures: Summary = {};
const slugs = [...change.agencies.keys()].sort();
const missing: string[] = [];
for (let i = 0; i < slugs.length; i += 8) {
  await Promise.all(slugs.slice(i, i + 8).map(async slug => {
    const text = await r2Get(agencyFileKey({ releaseId, agencyPrefix: releaseAgenciesPrefix(releaseId), agencyReuse }, slug));
    if (!text) { missing.push(slug); return; }
    figures[slug] = summarizeFeatures((JSON.parse(text) as { features?: Parameters<typeof summarizeFeatures>[0] }).features ?? []);
    writeFileSync(join(liveDir, 'agencies', `${slug}.json`), text);
  }));
}
// A read that mostly fails would read as a quiet week.
if (missing.length > slugs.length / 20) throw new Error(`${missing.length} of ${slugs.length} agencies' live files could not be read from ${releaseId}.`);
writeFileSync(join(liveDir, 'period-figures.json'), JSON.stringify(figures));

// The live release has no trips summary or gate report, and one missing side reads as a change at every agency.
const { diffs, compared, notes } = compareSides(readSide(liveDir), { ...change, tripsSummary: null, report: null, flags: [] });
const result = readResult(diffs, compared, outcomes);
const before = existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : '';
const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run, GITHUB_SHA: sha } = process.env;
const section = weekSection(result, {
  day: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }),
  commit: sha ?? 'unknown',
  releaseId,
  runUrl: server && repo && run ? `${server}/${repo}/actions/runs/${run}` : undefined,
  before: endedBefore(before),
});
writeFileSync(reportFile, withWeek(before, section));
const json = arg('json');
if (json) writeFileSync(resolve(json), JSON.stringify({ releaseId, missing, notes, result, diffs }));
if (process.env.GITHUB_ACTIONS) console.log(`::notice title=Weekly test rebuild::${resultLine(result)}`);
console.log(section);
