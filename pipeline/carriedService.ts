/**
 * CIV-6050: what an output remembers of the service it doesn't show. The release gate compares a new output with the live
 * one, so once a holiday week's map is live, a line that was off that week is no longer on it, and a January file without
 * the line would pass unseen. Each output therefore carries the lines that passed as out for the week, with the figures the
 * gate needs to look for them, until they run again, are renamed, or a person lets one go with --allow. Pure.
 */
import { routeIdOfSignature } from './releaseDiffRules.js';
import type { ArtifactSummary, CarriedService, ServiceWindow } from './releaseDiffSummary.js';
import { lostLines } from './releaseDiffChecks.js';
import { weekEvidence, withOutLines } from './releaseDiffWeek.js';

/** What the new output carries on from the live one. A line the gate holds isn't here: publishing it took a person's --allow. */
export function carriedServiceOf(live: ArtifactSummary | null, next: ArtifactSummary, service?: ServiceWindow): CarriedService | null {
  if (!live) return null;
  const drawn = new Set(next.routeSignatures.map(routeIdOfSignature));
  const week = weekEvidence(live, next);
  // The usual week is read (MAP_WEEK off): nothing new goes out, and what was out is still looked for.
  if (!week) {
    const left = Object.entries(live.carriedService?.out ?? {}).filter(([line]) => !drawn.has(line));
    return left.length ? { out: Object.fromEntries(left) } : null;
  }
  const before = withOutLines(live);
  const out: NonNullable<CarriedService['out']> = {};
  for (const { line, pass } of lostLines(live, next, service)) {
    // A line the same file ends while its other service runs on ended on its own date (CIV-4398): nothing to look for.
    if (pass !== 'later' && pass !== 'still-out' && !(pass === 'same-file' && (week.endsFirst || next.ordinaryService?.[line]?.back))) continue;
    const name = before.lineLongNames?.[line];
    out[line] = {
      trips: week.before(line) ?? [0, 0, 0],
      routeIds: before.lineRouteIds?.[line] ?? [line],
      ...(name ? { name } : {}),
      ends: before.routeSignatures.filter(sig => routeIdOfSignature(sig) === line).map(sig => sig.slice(line.length + 1)),
    };
  }
  const ordinary: NonNullable<CarriedService['ordinary']> = {};
  if (week.endsFirst) for (const line of week.liveLines) { const trips = week.before(line); if (trips?.some(n => n > 0)) ordinary[line] = trips; }
  if (!Object.keys(out).length && !Object.keys(ordinary).length) return null;
  return { ...(Object.keys(out).length ? { out } : {}), ...(Object.keys(ordinary).length ? { ordinary } : {}) };
}

const HEAD = '{"type":"FeatureCollection",';

/** The route file with what it carries on written in, beside its other top-level fields. */
export function withCarriedService(geojson: string, carried: CarriedService | null): string {
  if (!carried) return geojson;
  if (!geojson.startsWith(HEAD)) throw new Error('carriedService: the route file does not start as a FeatureCollection');
  return `${HEAD}"carriedService":${JSON.stringify(carried)},${geojson.slice(HEAD.length)}`;
}
