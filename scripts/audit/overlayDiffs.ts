/**
 * CIV-4519: the map overlay kind for compare-dry-runs.ts. No artifact stores the overlays: they are drawn from each
 * agency's route GeoJSON by computeFrequencySegmentOverlay (shared/frequencySegments.ts), the stretches of a row that
 * meet the max-headway filter where the whole row doesn't. So each side's agency file goes through that side's own copy
 * of the function (the base checkout's, passed as --base-src; this checkout's for the change), for every period and every
 * public max-headway setting, and a row whose overlay appears, disappears or changes shape is one change. Segments carry
 * no stop IDs, so a shape is its pieces' first and last coordinates. Replaces Data's throwaway /tmp overlay scripts
 * (CIV-4452, #2271).
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AgencyLayers, TimePeriod } from '../../shared/cardTypes.js';
import { PERIOD_KEYS } from '../../shared/config.js';
import type { computeFrequencySegmentOverlay } from '../../shared/frequencySegments.js';
import { PUBLIC_TIER_MAXES } from '../../shared/rules/frequency.js';

export type OverlayFn = typeof computeFrequencySegmentOverlay;
/** Every period the map's filter offers ("all" first) by every public max-headway setting. */
export const OVERLAY_PERIODS: readonly TimePeriod[] = ['all', ...PERIOD_KEYS];
export const OVERLAY_MAXES: readonly number[] = PUBLIC_TIER_MAXES;

/** What compare-dry-runs reports per change (its Diff, without importing it back). */
export interface OverlayDiff { kind: 'map overlays'; slug: string; where: string; what: string; base: string; change: string }

type SegmentProps = { routeId?: string; routeShortName?: string | null; routeLongName?: string | null; directionId?: number; headsign?: string | null; day?: string | null; routeBranch?: string | null };
const at = (c: readonly number[]) => c.map(v => v.toFixed(5)).join(',');

/**
 * One agency's overlays: "<period>|<max>|<row>" to the row's pieces ("start->end", sorted, joined by " ; "). A row is
 * route, direction, headsign, day and branch, as the map draws it; a row the overlay doesn't draw is absent.
 */
export function overlayShapes(compute: OverlayFn, slug: string, collection: GeoJSON.FeatureCollection): Map<string, string> {
  const layers: AgencyLayers = { [slug]: collection };
  const out = new Map<string, string[]>();
  for (const period of OVERLAY_PERIODS) {
    for (const max of OVERLAY_MAXES) {
      for (const s of compute(layers, period, max, 'default', layers).segments) {
        const p = (s.properties ?? {}) as SegmentProps;
        const name = p.routeShortName || p.routeLongName || p.routeId;
        const row = `${name} ${p.day ?? ''} dir ${p.directionId ?? ''} to ${p.headsign ?? ''}${p.routeBranch ? ` (${p.routeBranch})` : ''}`;
        const c = s.geometry.coordinates;
        const key = `${period}|${max}|${row}`;
        const list = out.get(key) ?? [];
        list.push(`${at(c[0])}->${at(c[c.length - 1])}`);
        out.set(key, list);
      }
    }
  }
  return new Map([...out].map(([k, pieces]) => [k, pieces.sort().join(' ; ')]));
}

const pieces = (shape: string | undefined) => (shape ? `${shape.split(' ; ').length} piece${shape.includes(' ; ') ? 's' : ''}: ${shape}` : 'none');

/** One agency's overlays, base against change: a row's overlay drawn, gone or reshaped, per period and max headway. */
export function diffOverlays(slug: string, base: ReadonlyMap<string, string>, change: ReadonlyMap<string, string>): OverlayDiff[] {
  const diffs: OverlayDiff[] = [];
  for (const key of [...new Set([...base.keys(), ...change.keys()])].sort()) {
    const b = base.get(key);
    const c = change.get(key);
    if (b === c) continue;
    const [period, max, ...row] = key.split('|');
    const what = !b ? 'overlay drawn' : !c ? 'overlay gone' : 'overlay shape';
    diffs.push({ kind: 'map overlays', slug, where: `${row.join('|')}, ${period}, max ${max} min`, what, base: pieces(b), change: pieces(c) });
  }
  return diffs;
}

/** A checkout's computeFrequencySegmentOverlay: this one's, or (base side) the one under --base-src. */
export async function loadOverlayFn(srcDir?: string): Promise<OverlayFn> {
  const path = srcDir ? resolve(srcDir, 'shared/frequencySegments.ts') : resolve(import.meta.dirname, '../../shared/frequencySegments.ts');
  const mod = await import(pathToFileURL(path).href) as { computeFrequencySegmentOverlay: OverlayFn };
  return mod.computeFrequencySegmentOverlay;
}
