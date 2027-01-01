/**
 * CIV-7101, CIV-8059: the public agencies a dry run didn't build, by name and reason, so no count taken from it looks complete when it isn't.
 *
 *   npx tsx scripts/audit/leftOutAgencies.ts tmp/dry-run/<run id>
 *       one line for a saved dry run: how many public agencies its files hold, and each one they don't. scripts/ops/cloud-job.sh ends every job that
 *       reads a dry run with it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { readAgencyConfigs } from '../../pipeline/agencyConfigFiles.js';
import { NOT_ON_SITE_REASON } from '../../pipeline/reprocessArgs.js';
import { agencyInPublicRelease, type ShowsEntry } from '../../shared/agencyShows.js';
import { ranDirectly } from '../lib/ranDirectly.js';

export interface GateReport { agencies?: Array<{ slug: string; status?: string; reason?: string }> }
/** An agency the site shows that the run didn't compare, with why. */
export interface LeftOut { slug: string; reason: string }
const NO_FILE = 'no agency file on one side';
export const NOT_IN_REPORT = "public, but not in the run's own report";
export const NEVER_REFRESHED = 'public, but the build skips it (never refreshed, or its tiles are pending)';
/** A run of a few named agencies leaves out hundreds: past this many under one reason, only the number is given. */
const NAMED_AT_MOST = 200;

/** Atlas's agencies: the public ones (the release holds their route files), and how many others there are. */
export function agencyList(root = resolve(import.meta.dirname, '../..')): { onSite: Set<string>; others: number } {
  const all = readAgencyConfigs(join(root, 'config/agencies')) as unknown as Array<ShowsEntry & { slug: string }>;
  const onSite = new Set(all.filter(agencyInPublicRelease).map(a => a.slug));
  return { onSite, others: all.length - onSite.size };
}

/**
 * Every agency either side tried that isn't on both, from the runs' own reports, and (CIV-8059) every public agency those reports don't name at all
 * or set aside as not on the site. Agencies the site doesn't show aren't counted.
 */
export function leftOutAgencies(base: GateReport | null, change: GateReport | null, compared: ReadonlySet<string>, onSite: ReadonlySet<string> = new Set()): LeftOut[] {
  const out = new Map<string, string>();
  for (const a of [...change?.agencies ?? [], ...base?.agencies ?? []]) {
    if (compared.has(a.slug)) continue;
    if (a.reason === NOT_ON_SITE_REASON) { if (onSite.has(a.slug) && !out.has(a.slug)) out.set(a.slug, NEVER_REFRESHED); continue; }
    // The side that didn't build it says why; one built on both but with a file missing has no reason of its own.
    if (a.status !== 'processed') { if (!out.has(a.slug) || out.get(a.slug) === NO_FILE) out.set(a.slug, a.reason ?? a.status ?? NO_FILE); }
    else if (!out.has(a.slug)) out.set(a.slug, NO_FILE);
  }
  for (const slug of onSite) if (!compared.has(slug) && !out.has(slug)) out.set(slug, NOT_IN_REPORT);
  return [...out].map(([slug, reason]) => ({ slug, reason })).sort((a, b) => a.slug.localeCompare(b.slug));
}

/** The report's first line when agencies are missing: how many, then each by name under its reason (dates taken out, so one reason is one group). */
export function leftOutLine(leftOut: readonly LeftOut[], compared: number, done = 'compared'): string {
  const groups = new Map<string, string[]>();
  for (const { slug, reason } of leftOut) {
    const short = reason.startsWith('release diff gate: ')
      ? `held by the release gate (${[...new Set([...reason.matchAll(/--allow \S+?:([a-z-]+) after review/g)].map(m => m[1]))].join(', ') || 'no flag named'})`
      : reason.replace(/\(?\b\d{8}\b\)?/g, '').replace(/gtfs\/archive\/\S+/g, 'zip').replace(/\s+([,;)]|$)/g, '$1').replace(/\s{2,}/g, ' ').trim();
    groups.set(short, [...(groups.get(short) ?? []), slug]);
  }
  const list = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([reason, slugs]) => `${reason} (${slugs.length})${slugs.length > NAMED_AT_MOST ? '' : `: ${slugs.join(', ')}`}`);
  return `**Not every agency: ${compared} of ${compared + leftOut.length} ${done}, ${leftOut.length} left out.** ${list.join('. ')}.`;
}

/** The number of agencies the site doesn't show, so nobody takes them for missing ones (CIV-8059: 48 of them read as a gap for a morning). */
export const othersLine = (others: number): string => `Atlas has ${others} more ${others === 1 ? 'agency' : 'agencies'} that the public site doesn't show; they aren't counted here.`;

/** A saved dry run's line: its changed side, or the only side it has. */
export function dryRunLine(dir: string, list = agencyList()): string {
  const files = (at: string): string[] => (existsSync(at) ? readdirSync(at, { recursive: true, encoding: 'utf8' }) : []);
  const read = new Set(files(join(dir, 'change')).filter(f => /\.json$/.test(f)).map(f => basename(f, '.json')).filter(slug => list.onSite.has(slug)));
  const at = files(join(dir, 'report-change')).find(f => f.endsWith('derived-reprocess/report.json'));
  const report = at ? JSON.parse(readFileSync(join(dir, 'report-change', at), 'utf8')) as GateReport : null;
  const leftOut = leftOutAgencies(null, report, read, list.onSite);
  return `Dry run ${basename(resolve(dir))}: ${leftOut.length ? leftOutLine(leftOut, read.size, 'built').replaceAll('**', '') : `all ${read.size} public agencies are in it.`} ${othersLine(list.others)}`;
}

if (ranDirectly(import.meta.url)) {
  if (!process.argv[2]) { console.error('Usage: npx tsx scripts/audit/leftOutAgencies.ts tmp/dry-run/<run id>'); process.exit(2); }
  console.log(dryRunLine(process.argv[2]));
}
