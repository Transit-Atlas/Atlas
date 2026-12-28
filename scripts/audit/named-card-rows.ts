/**
 * CIV-6775, CIV-7589: route cards named by hand (NAMED_LISTS) stop matching, with no test failing, when a refresh changes a route ID, a short name, a
 * direction or a destination. This lists every name that matches nothing in a release. Read-only.
 *
 *   npx tsx scripts/audit/named-card-rows.ts                       the live release
 *   npx tsx scripts/audit/named-card-rows.ts --release <id>        a release not live yet
 *   npx tsx scripts/audit/named-card-rows.ts --folder <folder>     agency files on disk, such as a dry run's change folder
 *
 * --dates lists every name with the day it was last read against a timetable. scripts/ops/named-cards-check.ts runs the same check after each refresh.
 * Exits 1 when a name matches nothing or an agency's file can't be read.
 */
import '../../shared/count-reads.mjs';
import { readFileSync } from 'node:fs';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { checkNamedCards, lastRead, lastReadLines, NAMED_LISTS } from './namedCardRows';

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const base = process.env.ATLAS_CLOUD_DATA ?? DEFAULT_R2_PUBLIC_URL;
const get = async (path: string): Promise<string> => {
  const r = await fetch(`${base}/${path}`, { headers: { 'User-Agent': 'curl/8.4.0' } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
};

const folder = arg('folder'), release = arg('release');
const pointer = folder ? null : JSON.parse(await get(release ? `atlas/releases/${release}/manifest.json` : 'atlas/release.json')) as AgencyFilePointer;
const { checked, stale, offThatDay, unread } = await checkNamedCards(async agency => (folder ? readFileSync(`${folder}/${agency}.json`, 'utf8') : get(agencyFileKey(pointer!, agency))));
for (const { name, list } of stale) console.log(`matches nothing: ${name} (${list}, last read ${lastRead(name, list) ?? 'no date'})`);
for (const { name, list } of offThatDay) console.log(`not running that day: ${name} (${list})`);
for (const agency of unread) console.log(`could not read ${agency}`);
if (process.argv.includes('--dates')) for (const { list, names } of NAMED_LISTS) for (const name of names) console.log(`${lastRead(name, list) ?? 'no date'}  ${name} (${list})`);
console.log(lastReadLines().join('\n'));
console.log(`${folder ?? pointer!.releaseId}: ${checked} names on ${NAMED_LISTS.length} lists checked, ${stale.length + unread.length} problems, ${offThatDay.length} not running that day`);
process.exit(stale.length + unread.length ? 1 : 0);
