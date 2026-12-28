/**
 * CIV-1092: the before/after counts for the corridors prototype (Strategy's brief, 2026-12-12), read-only. Per agency,
 * day type and period: shared stretches and km whose combined tier is better (up) or worse (down, a bug) than the best of
 * their routes alone on the same stops; stretches only the combined service makes frequent; stretches reading more
 * frequent than their merged departures allow; trips counted on a stretch that skip one of its stops. Reads the
 * published timetable and route lines over the public URL; writes only the JSON report it is given.
 *
 * Usage: npx tsx scripts/corridors/count-stretches.ts <out.json> <slug> [<slug>...]
 */
import { writeFileSync } from 'node:fs';
import { findCombinedStretches, stretchFeatures, type CombinedStretch, type RouteLineFeature } from '../../pipeline/combinedStretches';
import { collapseBunched } from '../../shared/combinedService';
import { departuresInWindow } from '../../pipeline/headway/windows';
import { DAY_TYPES } from '../../shared/dayTypes';
import { PERIOD_KEYS, PERIOD_MINUTES } from '../../shared/rules/periods';
import { FREQUENT_MINUTES } from '../../shared/rules/frequency';
import { publicTierIndex } from '../../shared/publicTierIndex';
import { metresBetween, lonLatPoint } from '../../shared/geoDistance';
import { DEFAULT_R2_PUBLIC_URL, RELEASE_POINTER_KEY } from '../../shared/rules/paths';
import { DAY_BIT, VISIT_FIELDS, splitTimetable, tripsBetween, type Timetable } from '../../shared/timetable';
import { placeOfStop, stretchReading } from '../../pipeline/combinedStretches';
import { agencyFileKey } from '../../shared/agencyReuse';
import { readReleaseTimetable, sharedTimetableLine, type TimetablePointer } from '../../shared/releaseTimetable';

const base = (process.env.VITE_R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL).replace(/\/$/, '');
const getText = async (key: string): Promise<string | null> => { const r = await fetch(`${base}/${key}`); if (r.status === 404) return null; if (!r.ok) throw new Error(`${key}: HTTP ${r.status}`); return r.text(); };
const get = async <T>(key: string): Promise<T> => { const r = await fetch(`${base}/${key}`); if (!r.ok) throw new Error(`${key}: ${r.status}`); return r.json() as Promise<T>; };
/** A wait's public tier rank, 0 the most frequent. */
const tier = publicTierIndex;
const km = (line: number[][]) => { let d = 0; for (let i = 1; i < line.length; i++) d += metresBetween(lonLatPoint(line[i - 1]), lonLatPoint(line[i])); return d / 1000; };

/** Trips counted on the stretch (first stop to last) that don't stop at every one of its stops. */
function skippers(t: Timetable, s: CombinedStretch, bit: number): number {
  const idx = new Map(t.places.map((p, i) => [p, i]));
  const want = s.places.map(p => idx.get(p)!);
  let n = 0;
  for (const [, , mask, v] of t.trips) {
    if ((mask & bit) === 0) continue;
    const seq: number[] = []; for (let k = 0; k < v.length; k += VISIT_FIELDS) seq.push(v[k]);
    const a = seq.indexOf(want[0]); if (a < 0) continue;
    const b = seq.indexOf(want[want.length - 1], a + 1); if (b < 0) continue;
    const between = new Set(seq.slice(a, b + 1));
    if (want.some(p => !between.has(p))) n++;
  }
  return n;
}

const [out, ...slugs] = process.argv.slice(2);
const release = await get<TimetablePointer>(RELEASE_POINTER_KEY);
const report: Record<string, unknown> = {};
for (const slug of slugs) {
  const text = await readReleaseTimetable(release, slug, getText, s => console.warn(sharedTimetableLine(release.releaseId, [s])));
  if (text == null) throw new Error(`${slug}: no timetable.`);
  const t = JSON.parse(text) as Timetable;
  const lines = await get<{ features: RouteLineFeature[] }>(agencyFileKey(release, slug));
  const placeOf = placeOfStop(t);
  const perDay: Record<string, unknown> = {};
  for (const day of DAY_TYPES) {
    const stretches = findCombinedStretches(t, day);
    const drawn = new Map(stretchFeatures(stretches, lines.features, day, placeOf).map(f => [f.properties.corridorId as string, km(f.geometry.coordinates)]));
    const skipping = stretches.reduce((n, s) => n + skippers(t, s, DAY_BIT[day]), 0);
    // Count 4: what the MCP's combined_frequency gives for the stretch's two end stops (tripsBetween on the same timetable).
    const { index, shards: [allPlaces] } = splitTimetable(t, undefined, Infinity);
    const mcpStarts = new Map(stretches.map(s => [s.id, tripsBetween(index, p => allPlaces.places[p], [s.places[0]], [s.places[s.places.length - 1]], day).map(r => r.start)]));
    const periods: Record<string, unknown> = {};
    for (const pk of PERIOD_KEYS) {
      const c = { mcpDiffers: 0, mcpDiffersSkip: 0, mcpDiffersFloor: 0, mcpExamples: [] as string[], stretches: 0, drawn: 0, up: 0, upKm: 0, down: 0, downKm: 0, frequentGain: 0, frequentGainKm: 0, tooFrequent: 0, uneven: 0, downIds: [] as string[], gainExamples: [] as string[] };
      for (const s of stretches) {
        const r = s.periods[pk];
        if (r.wait == null) continue;
        c.stretches++;
        const d = drawn.get(s.id) ?? 0; if (drawn.has(s.id)) c.drawn++;
        if (r.uneven) c.uneven++;
        const mcp = stretchReading(mcpStarts.get(s.id)!, PERIOD_MINUTES[pk].start, PERIOD_MINUTES[pk].end).wait;
        if (mcp !== r.wait) {
          c.mcpDiffers++;
          if (mcpStarts.get(s.id)!.length !== s.starts.length) c.mcpDiffersSkip++; else if (r.fromRoute) c.mcpDiffersFloor++;
          if (c.mcpExamples.length < 3) c.mcpExamples.push(`${s.routes.join('+')} ${s.places[0]}>${s.places[s.places.length - 1]}: map ${r.wait}, MCP ${mcp}${r.fromRoute ? ' (best route)' : ''}`);
        }
        const own = s.routes.map(n => s.routePeriods[n][pk].wait).filter((w): w is number => w != null);
        const best = own.length ? Math.min(...own) : null;
        if (best == null || tier(r.wait) < tier(best)) { c.up++; c.upKm += d; }
        else if (tier(r.wait) > tier(best)) { c.down++; c.downKm += d; if (c.downIds.length < 5) c.downIds.push(`${s.routes.join('+')} ${s.id} combined ${r.wait} best own ${best}`); }
        if (r.wait <= FREQUENT_MINUTES && (best == null || best > FREQUENT_MINUTES)) { c.frequentGain++; c.frequentGainKm += d; if (c.gainExamples.length < 3) c.gainExamples.push(`${s.routes.join('+')} ${s.id}: ${r.wait} (own ${own.join('/') || 'none'})`); }
        // The merged departures' own mean gap: a reading below it shows more service than the schedule has.
        if (!r.uneven && !r.fromRoute && r.departures >= 2 && r.wait < Math.round(meanGap(s, pk))) c.tooFrequent++;
      }
      periods[pk] = { ...c, upKm: +c.upKm.toFixed(1), downKm: +c.downKm.toFixed(1), frequentGainKm: +c.frequentGainKm.toFixed(1) };
    }
    perDay[day] = { stretches: stretches.length, drawnLines: drawn.size, tripsSkippingAStop: skipping, periods };
  }
  report[slug] = perDay;
  console.log(`${slug}: done`);
}
writeFileSync(out, JSON.stringify(report, null, 1));

/** The mean gap of the stretch's merged departures in the period, read with the pipeline's own window reader. */
function meanGap(s: CombinedStretch, pk: (typeof PERIOD_KEYS)[number]): number {
  const { start, end } = PERIOD_MINUTES[pk];
  const list = collapseBunched(departuresInWindow(s.starts, start, end, true));
  return list.length >= 2 ? (list[list.length - 1] - list[0]) / (list.length - 1) : Infinity;
}
