/** CIV-6296 and CIV-6303, read-only: the live release's weekday cards and lists. Totals only; a name goes to stderr with --names. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../../shared/routeCardRows';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildRouteFacts } from '../../../shared/routeFacts';
import { routeListDisplay, routeListFilterDisplay } from '../../../shared/routeListDisplay';
import { tierOfHeadway } from '../../../shared/colors';
import { rowOwnTripsEven } from '../../../shared/rowTrips';

const arg = (n: string) => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1];
const [part, parts] = (arg('part') ?? '0/1').split('/').map(Number);
const only = arg('only')?.split(',');
const slugs = only ?? readdirSync('config/agencies').filter(f => f.endsWith('.json') && f !== 'order.json').map(f => f.slice(0, -5)).sort().filter((_, i) => i % parts === part);
const base = 'https://data.transitatlas.fyi';
/** The copied release (ATLAS_PUBLIC_DATA: the public address refuses GitHub's machines), else the public address. Null when the file isn't there. */
const local = process.env.ATLAS_PUBLIC_DATA;
async function readJson(path: string): Promise<any> {
  if (!local) { const r = await fetch(`${base}/${path}`); if (r.status === 404) return null; if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
  if (!existsSync(`${local}/${path}`)) return null;
  const b = readFileSync(`${local}/${path}`);
  return JSON.parse((b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b).toString('utf8'));
}
const G = globalThis as { STUDY_A?: boolean };
const n: Record<string, number> = {}, seen: Record<string, Set<string>> = {};
const add = (k: string, agency: string, route: string, note = '') => {
  n[k] = (n[k] ?? 0) + 1;
  (seen[`${k} | routes`] ??= new Set()).add(`${agency}|${route}`);
  (seen[`${k} | agencies`] ??= new Set()).add(agency);
  if (only) console.error(k, agency, route, note);
};
async function main() {
  const { releaseId } = await readJson('atlas/release.json') as { releaseId: string };
  for (const slug of slugs) {
    let j: any;
for (let i = 0; i < 3 && !j; i++) try { j = await readJson(`atlas/releases/${releaseId}/agencies/${slug}.json`); if (!j) break; } catch (e) { if (i === 2) console.error('read failed', (e as Error).message.slice(0, 80)); }
    if (!j) { n['not read (not published, or a failed read)'] = (n['not read (not published, or a failed read)'] ?? 0) + 1; continue; }
    n.read = (n.read ?? 0) + 1;
    normalizeRouteFilterFeatures(j.features);
    const keys = new Map<string, string>();
    for (const f of j.features) if (f.geometry?.type === 'LineString' && f.properties.routeId) keys.set(buildRouteFacts({ ...f.properties, agencySlug: slug }).key, f.properties.routeShortName ?? f.properties.routeLongName);
    for (const [key, name] of keys) for (const day of ['Weekday', 'Saturday', 'Sunday'] as const) for (const period of ['amPeak', 'midday', 'pmPeak', 'evening', 'late'] as const) {
      const card = buildCurrentRoute(key, { [slug]: j } as never, day as never, period) as any;
      if (!card) continue;
      const view = `${day} ${period}`;
      const model = () => buildRouteCardModel({ directions: card.directions, routeShortName: card.routeShortName, routeLongName: card.routeLongName, directionGroups: buildDirectionGroups(card, period), agencyFeatures: j.features, period, maxHeadway: Infinity, nightView: false, stableColors: false } as never) as any;
      const read = () => model().groups.map((g: any) => ({ shared: g.shared, rows: g.rows.map((r: any) => ({ label: r.label, d: r.feature, v: r.display(null).value })) }));
      G.STUDY_A = false;
      const now = read();
      n['card views'] = (n['card views'] ?? 0) + 1;
      // CIV-6296: rows that read Irregular though their own trips come evenly, 3 or more, because the whole day's row is graded a one-off.
      const hit = now.flatMap((g: any) => g.rows.filter((r: any) => r.v.rowNoRegular && r.d.tier === 'span' && rowOwnTripsEven(r.d, period)).map((r: any) => ({ g, r })));
      if (hit.length) {
        G.STUDY_A = true;
        const then = read();
        G.STUDY_A = false;
        now.forEach((g: any, gi: number) => g.rows.forEach((r: any, ri: number) => {
          if (!r.v.rowNoRegular || r.d.tier !== 'span') return;
          const w = then[gi]?.rows[ri];
          if (!w || w.v.rowNoRegular || w.v.isLimited) return;
          const words = w.v.headwayLabel ?? `every ${w.v.shownHeadway ?? w.v.headway}`;
          add('6296 rows Irregular to a figure', slug, name, `${view} ${r.label}: ${words}`);
          if (w.v.edgeText) add('6296 of those, with from or until', slug, name);
          const shown = w.v.shownHeadway ?? w.v.headway, own = r.d.headwayByPeriod?.[period], kind = w.v.edgeText ? 'starts or stops partway' : 'runs through';
          add(`6296 split: ${kind}, ${shown > 60 ? 'over 60' : '60 or under'}`, slug, name, `${view} ${r.label}: ${words} | own spacing ${own}, longest gap ${r.d.maxGapByPeriod?.[period]}, trips by hour ${JSON.stringify(r.d.departuresByHour)}`);
          if (typeof own === 'number' && Math.abs(shown - own) > Math.max(5, own * 0.25)) add(`6296 split: ${kind}, shown is not the trips' own spacing`, slug, name, `${view} ${r.label}: ${words} | own spacing ${own}`);
          if ((w.v.shownHeadway ?? w.v.headway) > 60) add('6296 of those, over 60', slug, name);
          if (g.rows.length === 1 && !g.shared) add("6296 of those, the direction's only line", slug, name, `${view} ${r.label}: ${words}`);
        }));
      }
      // CIV-6303: a list with no figure beside a card whose every line has one.
      const list = routeListDisplay(card.directions, period);
      const rows = now.flatMap((g: any) => g.rows), lines = rows.length + now.filter((g: any) => g.shared).length;
      if (list.headway == null && lines > 0) {
        const kind = list.noRegular ? 'list Irregular' : 'list says nothing';
        add(`6303 ${kind}, card has lines`, slug, name);
        if (rows.every((r: any) => !r.v.isLimited && !r.v.rowNoRegular && r.v.headway != null)) {
          const all = rows.map((r: any) => r.v.headwayLabel ?? `every ${r.v.shownHeadway ?? r.v.headway}`);
          const every = Math.max(...rows.map((r: any) => r.v.shownHeadway ?? r.v.headway));
          if (every > 60) add(`6303 ${kind}: every line has a figure, one over 60`, slug, name);
          else {
            add(`6303 ${kind}: every line has a figure, 60 or under`, slug, name, `${view}: ${all.join(' ; ')}`);
            if (rows.every((r: any) => r.v.edgeText)) add(`6303 ${kind}: of those, every line says from or until`, slug, name);
if (kind === 'list Irregular') {
              const wait = routeListFilterDisplay(card.directions, period).headway, grey = wait == null || tierOfHeadway(wait) === 'infrequent';
              const partway = rows.some((r: any) => r.v.edgeText && /\b(from|until)\b/.test(r.v.headwayLabel ?? r.v.edgeText));
              const stretchEdge = card.directions.some((d: any) => { const e = d.stretchPeriodEdge?.[period]; return e && (e.from != null || e.until != null); });
              add(`2954 split: map ${grey ? 'grey' : 'coloured'}, ${!partway ? 'no line starts or stops partway' : stretchEdge ? 'a line starts or stops partway, its stretch has the time' : 'a line starts or stops partway, its stretch has no time'}`, slug, name, `${view}: ${all.join(' ; ')} | filter ${wait}`);
            }
            if (rows.some((r: any) => (r.d.stretchMeta?.main?.maxGap?.[period] ?? 0) > 60)) add(`6303 ${kind}: of those, a pause over an hour inside it`, slug, name, `${view}: ${all.join(' ; ')}`);
          }
        }
      }
    }
  }
  for (const [k, s] of Object.entries(seen)) n[k] = s.size;
  for (const [k, v] of Object.entries(n).sort()) console.log(`TOTAL\t${v}\t${k}`);
}
main().catch(e => { console.error(e); process.exit(1); });
