/**
 * CIV-6159: does a change to the route card's words move the map? The map takes a few line colours from what the card's rows read
 * (shared/steadyCardRows.ts), so a change meant only to reword a card has recoloured lines before (COTA 10, CIV-5314).
 *
 * Runs two copies of the code over the same published release and compares, for every line and part of the day: the frequency
 * filter's answer at every step, the line's colour figure, and whether it is drawn faded. With --cards it also compares every
 * route card's lines, and counts directions that run but read "No trips". Read-only: it reads the public release files.
 *
 *   npx tsx scripts/audit/map-unmoved.ts --before ../../Atlas --feeds /tmp/map-unmoved [--after .] [--cards] [--agency ttc,cta] [--out moves.json]
 *
 * --before and --after are checkouts of this repo. Exits 1 when the filter, a colour or a faded line moved, or a running direction
 * says "No trips" (CIV-6218).
 */
import '../../shared/count-reads.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { forgetSavedMarks } from '../../shared/steadyCardRows';
import { compareReadings, type CardReading, type LineReading, type Move } from './mapUnmoved';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';

const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const before = arg('before'), feeds = arg('feeds');
if (!before || !feeds) { console.error('Usage: npx tsx scripts/audit/map-unmoved.ts --before <checkout> --feeds <folder> [--after <checkout>] [--cards] [--agency a,b] [--out file]'); process.exit(2); }
const withCards = process.argv.includes('--cards');
const AT_ONCE = 4;

/** The functions one checkout answers with. */
async function codeOf(checkout: string) {
  const from = (file: string) => import(pathToFileURL(resolve(checkout, file)).href);
  const [normalize, filter, frequency, config, group, cards, runs, copy] = await Promise.all([
    from('shared/routeFilterNormalize.ts'), from('shared/routeHeadwayFilter.ts'), from('shared/rules/frequency.ts'), from('shared/config.ts'),
    from('shared/routeGroupKey.ts'), from('mcp/atlasData/cardLines.ts'), from('shared/routeRuns.ts'), from('shared/noticeCopy.ts')]);
  return { ...normalize, ...filter, ...frequency, ...config, ...group, ...cards, ...runs, ...copy };
}
type Code = Awaited<ReturnType<typeof codeOf>>;

function readAgency(code: Code, text: string): { lines: LineReading[]; cards: CardReading[] } {
  const features = JSON.parse(text).features.filter((f: { geometry?: { type?: string } }) => f.geometry?.type === 'LineString');
  forgetSavedMarks(features); // CIV-7730: or both sides would read the release's saved marks, and a change to their code would not show
  code.normalizeRouteFilterFeatures(features);
  const steps: readonly number[] = code.PUBLIC_TIER_MAXES;
  const lines: LineReading[] = [];
  const routes = new Map<string, Array<Record<string, unknown>>>();
  for (const { properties: p } of features) {
    for (const period of code.PERIOD_KEYS) {
      lines.push({ route: p.routeShortName ?? p.routeLongName ?? p.routeId, day: p.day, direction: p.directionId, to: p.headsign, period,
        passes: steps.flatMap(m => (code.featurePassesHeadwayFilter(p, period, m) ? [m] : [])).join(','),
        colour: code.routeFilterColourHeadway(p, period) ?? null, faded: p.partPeriodLineByPeriod?.[period] === true });
    }
    const key = `${p.day}|${code.routeGroupKey(p.routeShortName, p.routeId)}`;
    routes.set(key, [...(routes.get(key) ?? []), p]);
  }
  const cards: CardReading[] = [];
  if (withCards) for (const [key, rows] of routes) for (const period of code.PERIOD_KEYS) {
    const model = code.cardModelFor({ rows }, period);
    const ran = (dir: unknown) => code.departuresInPeriodClockHours(rows.filter(r => Number(r.directionId ?? 0) === Number(dir)), period);
    const dirs = [...new Set(rows.map(r => Number(r.directionId ?? 0)))];
    const groups = (model?.groups ?? []) as Array<{ dirId: number; hasVisibleRows: boolean; rows: unknown[]; shared: unknown; spanRows: unknown[] }>;
    const shows = (dir: number) => groups.some(g => Number(g.dirId) === dir && g.hasVisibleRows && (g.rows.length > 0 || g.shared != null || g.spanRows.length > 0));
    cards.push({ route: key, period, lines: code.cardLinesFor({ rows }, period).map((d: { lines: Array<{ label: string; value: string }> }) => d.lines.map(l => `${l.label}: ${l.value}`).join(' / ')).join(' || '),
      saysNoTrips: groups.filter(g => !g.hasVisibleRows && ran(g.dirId) > 0).length,
      leftOut: groups.length > 0 ? dirs.filter(d => ran(d) > 0 && !shows(d)).map(d => `${d}:${ran(d)}`) : [] });
  }
  return { lines, cards };
}

const get = async (path: string): Promise<string> => {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${DEFAULT_R2_PUBLIC_URL}/${path}`, { headers: { 'User-Agent': 'curl/8.4.0' } }).catch(() => null);
    if (r?.ok) return r.text();
    if (tries >= 3) throw new Error(`Could not read ${path}`);
  }
};
const releaseFile = JSON.parse(await get('atlas/release.json')) as Record<string, string>;
const release = releaseFile.releaseId ?? releaseFile.release ?? releaseFile.id;
// CIV-6370: an agency the pointer's agencyReuse takes from an earlier release is read there.
const holder: AgencyFilePointer = { releaseId: release, agencyPrefix: `atlas/releases/${release}/agencies`, agencyReuse: (JSON.parse(await get('atlas/release.json')) as Partial<AgencyFilePointer>).agencyReuse };
const agencies = arg('agency')?.split(',') ?? (JSON.parse(readFileSync(resolve(arg('after') ?? '.', 'public/data/catalog-public.json'), 'utf8')).agencies as Array<{ slug: string }>).map(a => a.slug);
mkdirSync(`${feeds}/${release}`, { recursive: true });
const [old, now] = await Promise.all([codeOf(before), codeOf(arg('after') ?? '.')]);
const moves: Array<Move & { agency: string }> = [];
const total = { agencies: 0, lines: 0, unreadable: [] as string[] };
const said = { before: { saysNoTrips: 0, leftOut: 0 }, after: { saysNoTrips: 0, leftOut: 0 } };
const stillOut: string[] = [];
let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < agencies.length) {
    const agency = agencies[next++];
    const file = `${feeds}/${release}/${agency}.json`;
    try {
      if (!existsSync(file)) writeFileSync(file, await get(agencyFileKey(holder, agency)));
      const text = readFileSync(file, 'utf8');
      const a = readAgency(old, text), b = readAgency(now, text);
      total.agencies++; total.lines += a.lines.length;
      moves.push(...compareReadings(a, b).map(m => ({ agency, ...m })));
      for (const [side, r] of [['before', a], ['after', b]] as const) for (const c of r.cards) { said[side].saysNoTrips += c.saysNoTrips; said[side].leftOut += c.leftOut.length; if (side === 'after' && c.leftOut.length) stillOut.push(`${agency} ${c.route} ${c.period} direction ${c.leftOut.join(', ')} trips`); }
    } catch (e) { total.unreadable.push(`${agency}: ${String(e).slice(0, 120)}`); }
  }
}));
const count = (what: Move['what']) => moves.filter(m => m.what === what).length;
console.log(JSON.stringify({ release, ...total, filter: count('filter'), colour: count('colour'), faded: count('faded'), ...(withCards ? { cards: count('card'), said } : {}) }, null, 1));
for (const m of moves.filter(x => x.what !== 'card').slice(0, 40)) console.log(`${m.what}: ${m.agency} ${m.where}: ${m.before} -> ${m.after}`);
for (const l of stillOut.slice(0, 20)) console.log(`left out: ${l}`);
if (arg('out')) writeFileSync(arg('out')!, JSON.stringify(moves));
process.exit(moves.some(m => m.what !== 'card') || said.after.saysNoTrips > 0 || total.unreadable.length > 0 ? 1 : 0);
