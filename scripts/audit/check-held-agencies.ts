/**
 * CIV-5460: the daily list of agencies the release gate is holding whose kept timetable ends within 14 days, or whose
 * hold is over 14 days old (pipeline/heldAgencyAlerts.ts). Writes the issue body to --out and `held=<count>` to
 * --github-output. Reads only; the daily feed check (.github/workflows/daily-feed-check.yml) files or updates the issue.
 *
 *   npx tsx scripts/audit/check-held-agencies.ts [--index public/data/index.json] [--pending-index <file>] [--today YYYYMMDD]
 *     --out <file> [--github-output <file>]
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { todayUtcYmd } from '../../shared/feedAvailability';
import { heldAgencyAlerts, heldAlertsMarkdown, type HeldAgency } from '../../pipeline/heldAgencyAlerts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const readAgencies = (path: string): HeldAgency[] => (JSON.parse(readFileSync(path, 'utf8')) as { agencies: HeldAgency[] }).agencies;

const today = arg('today') ?? todayUtcYmd();
const pendingPath = arg('pending-index');
// The open weekly refresh pull request's values win: an agency it already refreshed is no longer held there.
const pending = new Map((pendingPath && existsSync(pendingPath) ? readAgencies(pendingPath) : []).map(a => [a.slug, a]));
const agencies = readAgencies(arg('index') ?? 'public/data/index.json').map(a => pending.get(a.slug) ?? a);
const alerts = heldAgencyAlerts(agencies, today);
writeFileSync(arg('out') ?? 'held-agencies.md', heldAlertsMarkdown(alerts, today) + '\n');
console.error(alerts.length ? `Held agencies to raise: ${alerts.map(a => a.slug).join(' ')}` : 'No held agency to raise');
const out = arg('github-output');
if (out) appendFileSync(out, `held=${alerts.length}\n`);
