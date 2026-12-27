/**
 * CIV-6775: the route cards kept back by name (ROWS_KEPT_AS_MAIN and UNEVEN_LINE_CARDS) stop matching, with no test failing, when a refresh changes a
 * route ID, a direction or a destination. This lists every name that matches no line in a release. Read-only.
 *
 *   npx tsx scripts/audit/named-card-rows.ts                       the live release
 *   npx tsx scripts/audit/named-card-rows.ts --release <id>        a release not live yet
 *   npx tsx scripts/audit/named-card-rows.ts --folder <folder>     agency files on disk, such as a dry run's change folder
 *
 * Exits 1 when a name matches nothing or an agency's file can't be read.
 */
import { readFileSync } from 'node:fs';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import { UNEVEN_LINE_CARDS } from '../../shared/lastStopLines';
import { namesMatchingNothing } from './namedCardRows';

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const base = process.env.ATLAS_CLOUD_DATA ?? DEFAULT_R2_PUBLIC_URL;
const get = async (path: string): Promise<string> => {
  const r = await fetch(`${base}/${path}`, { headers: { 'User-Agent': 'curl/8.4.0' } });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
};

const folder = arg('folder'), release = arg('release');
const pointer = folder ? null : JSON.parse(await get(release ? `atlas/releases/${release}/manifest.json` : 'atlas/release.json')) as AgencyFilePointer;
const names = [...ROWS_KEPT_AS_MAIN, ...UNEVEN_LINE_CARDS];
let bad = 0;
await Promise.all([...new Set(names.map(name => name.split('::')[0]))].map(async agency => {
  try {
    const text = folder ? readFileSync(`${folder}/${agency}.json`, 'utf8') : await get(agencyFileKey(pointer!, agency));
    const lines = (JSON.parse(text) as { features: Array<{ properties: Record<string, unknown> }> }).features.map(f => f.properties);
    for (const name of namesMatchingNothing(names, agency, lines)) { bad++; console.log(`matches nothing: ${name}`); }
  } catch (e) { bad++; console.log(`could not read ${agency}: ${String(e).slice(0, 160)}`); }
}));
console.log(`${folder ?? pointer!.releaseId}: ${names.length} names checked, ${bad} problems`);
process.exit(bad ? 1 : 0);
