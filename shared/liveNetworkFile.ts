/**
 * CIV-6170: what Studio Live's network page draws before a route is opened, for a whole agency, in place of every route's own
 * week file (about 0.8 MB each; the TTC's 220 would be about 185 MB in the browser). Two files, so opening the page downloads
 * only the first:
 * - the lines (`<slug>-network-lines.json`): each route's stop pairs with their street lines, and its stops' names;
 * - one part of the day's figures (`<slug>-network-<band>.json`), asked only once a measure is picked.
 * Opening a route still loads that route's whole file. Unpacking gives the page's own models (routeMapModel, delayHeatModel,
 * overviewListModel) the fields they already read, so every line and figure comes from the same code as before.
 */
import { dashboardHold, liveRouteKey, qualityHold, weekForBand, withMainPatternTrip, type DashboardBand, type LiveV3 } from './liveDashboard.js';
import { LIVE_PERIOD_KEYS } from './rules/periods.js';
import { packLine, unpackLine } from './packedLine.js';

export const LIVE_NETWORK_BANDS: readonly DashboardBand[] = ['all', ...LIVE_PERIOD_KEYS];
export const liveNetworkLinesFileName = (slug: string): string => `${slug}-network-lines.json`;
export const liveNetworkBandFileName = (slug: string, band: DashboardBand): string => `${slug}-network-${band}.json`;

/** Per direction. */
type ByDir<T> = Record<string, T>;
interface PackedLines {
  /** Direction names. */
  n: ByDir<string>;
  /** The window's dates, by number in `dates`. */
  w: number;
  /** Each stop of a direction: [stop, the bands that have it (a bit each, LIVE_NETWORK_BANDS), order]. */
  s: ByDir<Array<[number, number, number]>>;
  /** The regular patterns' stops; absent in older analyses. */
  p?: ByDir<number[][]>;
  /** The street line of each stop pair: [from, to, line]. */
  l: ByDir<Array<[number, number, string]>>;
}
/** `stops`: every stop once, [id, name, longitude, latitude] (no place: the last two left out). */
export interface LiveNetworkLines { v: 1; stops: Array<[string, string] | [string, string, number, number]>; dates: string[][]; /** The routes in the summary's order (an object would put numbered routes first). */ order: string[]; routes: Record<string, PackedLines> }

interface PackedFigures {
  /** Each stop: [stop id, passages, late share]. */
  s: ByDir<Array<[string, number, number]>>;
  /** Bunching: [stop id, gaps, bad share]. */
  b: ByDir<Array<[string, number, number]>>;
  /** Extra wait: [stop id, minutes]. */
  x: ByDir<Array<[string, number]>>;
  /** Build-up, each direction in the analysis's order: [from, to, trips, typical minutes added, typical delay, 1 at a line end]. */
  u: Array<[number, Array<[string, string, number, number, number, 0 | 1]>]>;
  /** This week: late, trip time, bunching, extra wait, as the list reads them (weekForBand). */
  k: { late: [number, number] | null; trip: [number, number, number] | null; bunching: [number, number] | null; wait: [number, number] | null } | null;
}
export interface LiveNetworkFigures { v: 1; routes: Record<string, PackedFigures> }

const byDir = <T, R>(rows: readonly T[], dirOf: (x: T) => number, row: (x: T) => R): ByDir<R[]> => {
  const out: ByDir<R[]> = {};
  for (const x of rows) (out[dirOf(x)] ??= []).push(row(x));
  return out;
};

/** The routes the network page shows: a held route (a hold on record, or figures its data can't support) is never in it, as its own file answers. */
const shownRoutes = (slug: string, routes: ReadonlyMap<string, LiveV3>) =>
  [...routes].filter(([route, v3]) => v3.schema === 3 && !dashboardHold(slug, route) && !qualityHold(v3, liveRouteKey(slug, route)));

/** The lines file. */
export function liveNetworkLines(slug: string, routes: ReadonlyMap<string, LiveV3>): LiveNetworkLines {
  const stops: LiveNetworkLines['stops'] = [];
  const stopAt = new Map<string, number>();
  const dates: string[][] = [];
  const out: LiveNetworkLines['routes'] = {};
  for (const [route, v3] of shownRoutes(slug, routes)) {
    // A stop by its id, and by its name and place too, so two routes that name one differently each keep their own.
    const local = new Map<string, number>();
    const add = (id: string, name: string, at?: readonly [number, number] | null) => {
      const key = `${id}|${name}|${at ?? ''}`;
      const i = stopAt.get(key) ?? stopAt.set(key, stops.push(at ? [id, name, at[0], at[1]] : [id, name]) - 1).get(key)!;
      if (!local.has(id)) local.set(id, i);
      return i;
    };
    const s: PackedLines['s'] = {};
    const seen = new Map<string, [number, number, number]>();
    LIVE_NETWORK_BANDS.forEach((band, bit) => {
      for (const x of v3.bands[band]?.stops ?? []) {
        const key = `${x.directionId}|${x.stopId}`;
        let row = seen.get(key);
        if (!row) { row = [add(x.stopId, x.name, x.lonLat), 0, x.order]; seen.set(key, row); (s[x.directionId] ??= []).push(row); }
        row[1] |= 1 << bit;
      }
    });
    const index = (id: string) => local.get(id) ?? add(id, id);
    const days = JSON.stringify(v3.window.dates);
    let w = dates.findIndex(d => JSON.stringify(d) === days);
    if (w < 0) w = dates.push(v3.window.dates) - 1;
    out[route] = {
      n: v3.directionLabels, w, s,
      ...(v3.patterns ? { p: Object.fromEntries(Object.entries(v3.patterns).map(([d, ps]) => [d, ps.map(p => p.stops.map(x => index(x.stopId)))])) } : {}),
      l: Object.fromEntries(Object.entries(v3.segmentLines ?? {}).map(([d, ls]) => [d, ls.map(x => [index(x.from), index(x.to), packLine(x.coordinates)] as [number, number, string])])),
    };
  }
  return { v: 1, stops, dates, order: shownRoutes(slug, routes).map(([route]) => route), routes: out };
}

/** One part of the day's figures file. */
export function liveNetworkFigures(slug: string, routes: ReadonlyMap<string, LiveV3>, band: DashboardBand): LiveNetworkFigures {
  const out: LiveNetworkFigures['routes'] = {};
  for (const [route, raw] of shownRoutes(slug, routes)) {
    const v3 = withMainPatternTrip(raw);
    const data = v3.bands[band];
    const week = weekForBand(v3.weekly, band)?.thisWeek;
    out[route] = {
      s: byDir(data?.stops ?? [], x => x.directionId, x => [x.stopId, x.n, x.lateShare]),
      b: Object.fromEntries(v3.bunching.map(d => [d.directionId, (d.bands[band]?.stops ?? []).map(x => [x.stopId, x.n, x.badShare] as [string, number, number])])),
      x: byDir(v3.extraWait?.[band] ?? [], x => x.directionId, x => [x.stopId, x.extraWaitMin]),
      u: (data?.buildup ?? []).map(d => [d.directionId, d.stretches.map(x => [x.fromStopId, x.toStopId, x.n, x.medianAddedMin, x.medianDelayMin, x.terminal ? 1 : 0] as [string, string, number, number, number, 0 | 1])]),
      k: week ? {
        late: week.late && [week.late.share, week.late.n],
        trip: week.tripTime && [week.tripTime.n, week.tripTime.typicalMin, week.tripTime.scheduledMin],
        bunching: week.bunching && [week.bunching.share, week.bunching.gaps],
        wait: week.extraWait && [week.extraWait.minutes, week.extraWait.gaps],
      } : null,
    };
  }
  return { v: 1, routes: out };
}

/** Each route as the network page's models read it, for one part of the day: its lines, with that part's figures once they are in. */
export function liveNetworkRoutes(lines: LiveNetworkLines, band: DashboardBand, figures: LiveNetworkFigures | null): Map<string, LiveV3> {
  const bit = 1 << LIVE_NETWORK_BANDS.indexOf(band);
  const out = new Map<string, LiveV3>();
  for (const route of lines.order) {
    const r = lines.routes[route];
    const f = figures?.routes[route];
    const idOf = (i: number) => lines.stops[i][0];
    const nameOf = new Map<string, string>();
    const stops = Object.entries(r.s).flatMap(([d, rows]) => {
      const values = new Map((f?.s[d] ?? []).map(x => [x[0], x]));
      return rows.map(([i, bands, order]) => {
        const [stopId, name, lon, lat] = lines.stops[i];
        nameOf.set(stopId, name);
        const v = values.get(stopId);
        return { here: (bands & bit) !== 0, stop: { stopId, name, directionId: Number(d), order, n: v?.[1] ?? 0, lateShare: v?.[2] ?? 0, ...(lon != null && lat != null ? { lonLat: [lon, lat] as [number, number] } : {}) } };
      }).filter(x => x.here).map(x => x.stop);
    });
    const k = f?.k;
    const week = k && {
      late: k.late && { share: k.late[0], n: k.late[1] },
      tripTime: k.trip && { n: k.trip[0], typicalMin: k.trip[1], scheduledMin: k.trip[2], overMin: k.trip[1] - k.trip[2] },
      bunching: k.bunching && { share: k.bunching[0], gaps: k.bunching[1] },
      extraWait: k.wait && { minutes: k.wait[0], gaps: k.wait[1] },
    };
    out.set(route, {
      schema: 3,
      window: { days: lines.dates[r.w].length, requestedDays: lines.dates[r.w].length, dates: lines.dates[r.w] },
      directionLabels: r.n,
      bands: { [band]: {
        stops,
        buildup: (f?.u ?? []).map(([directionId, rows]) => ({ directionId, stretches: rows.map(([fromStopId, toStopId, n, medianAddedMin, medianDelayMin, end]) => ({
          fromStopId, toStopId, fromName: nameOf.get(fromStopId) ?? fromStopId, toName: nameOf.get(toStopId) ?? toStopId, n, medianAddedMin, medianDelayMin, ...(end ? { terminal: true } : {}),
        })) })),
      } },
      bunching: Object.entries(f?.b ?? {}).map(([d, rows]) => ({ directionId: Number(d), bands: { [band]: { stops: rows.map(([stopId, n, badShare]) => ({ stopId, n, badShare })) } } })),
      extraWait: { [band]: Object.entries(f?.x ?? {}).flatMap(([d, rows]) => rows.map(([stopId, extraWaitMin]) => ({ stopId, directionId: Number(d), extraWaitMin }))) },
      ...(r.p ? { patterns: Object.fromEntries(Object.entries(r.p).map(([d, ps]) => [d, ps.map((p, i) => ({ main: i === 0, trips: 0, stops: p.map(x => ({ stopId: idOf(x), name: lines.stops[x][1] })) }))])) } : {}),
      segmentLines: Object.fromEntries(Object.entries(r.l).map(([d, ls]) => [d, ls.map(([from, to, line]) => ({ from: idOf(from), to: idOf(to), coordinates: unpackLine(line) }))])),
      // The list reads this part of the day's week through weekForBand.
      weekly: week ? { thisWeek: week, lastWeek: week, bands: { [band]: { thisWeek: week, lastWeek: week } } } : undefined,
    } as unknown as LiveV3);
  }
  return out;
}
