#!/usr/bin/env npx tsx
/**
 * CIV-3312: MobilityData's GTFS Validator on each visible agency whose timetable changed this week (timetableChangedAt
 * within FEED_ACCURACY_CHANGED_DAYS), on the archived feed Atlas processed. Writes the listed notices per agency
 * (shared/rules/feedAccuracy.ts) as JSON for weekly-feed-accuracy.ts. Read-only: reads the private archive, writes only
 * the --out file and a temp folder.
 *
 *   GTFS_VALIDATOR_JAR=<path to cli jar> [JAVA=<java>] npx tsx scripts/audit/validate-changed-feeds.ts --out f.json [--today YYYY-MM-DD] [slug ...]
 *
 * The jar must match GTFS_VALIDATOR_JAR_SHA256. One feed at a time.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../../pipeline/loadEnv.js';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../pipeline/r2.js';
import { selectArchiveForAgency } from '../../pipeline/archiveSelection.js';
import { isActiveProductionFeed } from '../../shared/feedAvailability.js';
import { changedAgencies, validatorFindings, type ValidatorFinding, type ValidatorReport } from '../../pipeline/feedAccuracy.js';
import { GTFS_VALIDATOR_JAR_SHA256 } from '../../shared/rules/feedAccuracy.js';
import { assertKnownFlags } from '../../pipeline/cliFlags.js';
import { arg } from '../lib/cliArg.js';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--out': 'value', '--today': 'value' });
const out = arg('--out');
if (!out) throw new Error('Usage: validate-changed-feeds.ts --out <file.json> [--today YYYY-MM-DD] [slug ...]');
const today = arg('--today') ?? new Date().toISOString().slice(0, 10);
const only = new Set(args.filter((a, i) => !a.startsWith('--') && !['--out', '--today'].includes(args[i - 1] ?? '')));

const jar = process.env.GTFS_VALIDATOR_JAR;
if (!jar || !existsSync(jar)) throw new Error('Set GTFS_VALIDATOR_JAR to the validator CLI jar.');
const sum = createHash('sha256').update(readFileSync(jar)).digest('hex');
if (sum !== GTFS_VALIDATOR_JAR_SHA256) throw new Error(`The validator jar's SHA-256 is ${sum}, not the pinned ${GTFS_VALIDATOR_JAR_SHA256}.`);
const java = process.env.JAVA ?? 'java';

type Agency = Parameters<typeof selectArchiveForAgency>[1] & { slug: string; timetableChangedAt?: string | null };
const index = JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: Agency[] };
const agencies = only.size
  ? index.agencies.filter(a => only.has(a.slug))
  : changedAgencies(index.agencies.filter(a => isActiveProductionFeed(a)), today);
console.error(`${agencies.length} feed(s) to validate.`);

const result: Record<string, ValidatorFinding[]> = {};
const failed: Record<string, string> = {};
for (const a of agencies) {
  const dir = mkdtempSync(join(tmpdir(), `gtfs-validate-${a.slug}-`));
  try {
    const selection = selectArchiveForAgency(await r2ListArchiveObjects(`gtfs/archive/${a.slug}/`), a);
    if (!selection.ok) { failed[a.slug] = 'no archived feed'; continue; }
    const buffer = await r2GetArchiveBuffer(selection.key);
    if (!buffer) { failed[a.slug] = 'archived feed missing'; continue; }
    writeFileSync(join(dir, 'feed.zip'), buffer);
    const run = spawnSync(java, ['-Xmx6g', '-jar', jar, '-i', join(dir, 'feed.zip'), '-o', join(dir, 'out'), '-t', '2'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15 * 60_000 });
    const reportPath = join(dir, 'out', 'report.json');
    if (run.status !== 0 || !existsSync(reportPath)) { failed[a.slug] = `validator exit ${run.status}`; continue; }
    result[a.slug] = validatorFindings(JSON.parse(readFileSync(reportPath, 'utf8')) as ValidatorReport);
    console.error(`${a.slug}: ${result[a.slug].map(f => `${f.code} ${f.total}`).join(', ') || 'none'}`);
  } catch (error) {
    failed[a.slug] = error instanceof Error ? error.message : String(error);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
writeFileSync(out, JSON.stringify({ today, findings: result, failed }, null, 2));
console.error(`Wrote ${out}: ${Object.keys(result).length} validated, ${Object.keys(failed).length} failed.`);
