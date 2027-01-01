/**
 * CIV-8120: holds a count against its own list of agencies, and says so in the words every report gives: "covered X of Y, missing: …".
 * A count once said "0 not read" with 79 of its 497 agencies never checked: 73 had no stop marks, 5 were in no group, 1 had no signs.
 *
 *   const { reportCovered } = await import(`${process.cwd()}/scripts/ops/countCovered.ts`);
 *   reportCovered(meant, done, { [slug]: 'no marks' });     // prints the lines; the script then ends with exit 1 when one is missing
 *
 * Another language, or after several runs:
 *   npx tsx scripts/ops/countCovered.ts --meant=<file, one a line, or a,b,c> --done=<the same> [--why=<file: agency, tab, reason>]
 *
 * `meant` is what the count should cover, taken from before any grouping or splitting; `done` is only the agencies really counted.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readAgencyConfigs } from '../../pipeline/agencyConfigFiles.js';
import { assertKnownFlags } from '../../pipeline/cliFlags.js';
import { agencyInPublicRelease, type ShowsEntry } from '../../shared/agencyShows.js';
import { ranDirectly } from '../lib/ranDirectly.js';

/** An agency that isn't counted and whose script gave no reason. */
export const NO_REASON = 'not in the results, no reason given';

/** The lines to print, and whether every agency was covered. `onSite` is Atlas's public agencies: others are counted, never named. */
export function covered(meant: Iterable<string>, done: Iterable<string>, why: Readonly<Record<string, string>>, onSite: ReadonlySet<string>): { lines: string[]; whole: boolean } {
  const list = new Set(meant), got = new Set(done);
  if (!list.size) return { lines: ['covered 0 of 0: the list of agencies it was meant to cover is empty'], whole: false };
  const names = (slugs: string[]) => {
    const named = slugs.filter(s => onSite.has(s)).sort(), other = slugs.length - named.length;
    return [...named, ...(other ? [`${other} not on the public site`] : [])].join(', ');
  };
  // An agency with a reason isn't covered, whatever the results hold for it.
  const missing = [...list].filter(s => !got.has(s) || why[s]), by = new Map<string, string[]>();
  for (const s of missing) { const reason = why[s] ?? NO_REASON; by.set(reason, [...by.get(reason) ?? [], s]); }
  const said = [...by].sort((a, b) => b[1].length - a[1].length).map(([reason, slugs]) => `${reason} (${slugs.length}): ${names(slugs)}`);
  const extra = [...got].filter(s => !list.has(s)), off = [...onSite].filter(s => !list.has(s)).length;
  return {
    lines: [
      `covered ${list.size - missing.length} of ${list.size}, missing: ${said.join('. ') || 'none'}.`,
      ...(off ? [`Not every agency: ${off} of Atlas's ${onSite.size} public agencies were not on this count's list.`] : []),
      ...(extra.length ? [`Counted but not on its list (${extra.length}): ${names(extra)}.`] : []),
    ],
    whole: !missing.length,
  };
}

/** Prints them, and makes the script end with exit 1 when an agency is missing. */
export function reportCovered(meant: Iterable<string>, done: Iterable<string>, why: Readonly<Record<string, string>> = {}, root = resolve(import.meta.dirname, '../..')): boolean {
  const all = readAgencyConfigs(join(root, 'config/agencies')) as unknown as Array<ShowsEntry & { slug: string }>;
  const { lines, whole } = covered(meant, done, why, new Set(all.filter(agencyInPublicRelease).map(a => a.slug)));
  for (const line of lines) console.log(line);
  if (!whole) process.exitCode = 1;
  return whole;
}

if (ranDirectly(import.meta.url)) {
  const args = process.argv.slice(2);
  assertKnownFlags(args, { '--meant': 'value', '--done': 'value', '--why': 'value' });
  const opt = (name: string) => args.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1);
  const list = (name: string) => { const v = opt(name); if (v === undefined) { console.error(`countCovered: ${name}=<file or a,b,c> is needed`); process.exit(2); } return (existsSync(v) ? readFileSync(v, 'utf8') : v).split(/[\s,]+/).filter(Boolean); };
  const why = opt('--why');
  reportCovered(list('--meant'), list('--done'), why ? Object.fromEntries(readFileSync(why, 'utf8').split('\n').filter(Boolean).map(l => { const [slug, ...reason] = l.split('\t'); return [slug, reason.join(' ') || NO_REASON]; })) : {});
}
