/**
 * CIV-7046: the map colours kind for compare-dry-runs.ts. A route line is coloured by the frequency filter's own answer in the
 * part of the day picked (CIV-3685), not by its stored `tier`, so a report that compared tiers said 3 changes where the map
 * changed 253 (CIV-5837). Each side's rows go through that side's own copy of the map's rule (routeFilterColourHeadway, then
 * localRouteHeadwayColor, which mapColourDiffs-7046.test.ts holds to the map's paint expression), for the whole day and every part
 * of the day. A part of the day where the filter draws no line reads "no line"; the whole day draws every line.
 * Not covered here: section colours (the sections files' own line in the report), fading, width and the zoom a line appears at.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { localRouteHeadwayColor } from '../../shared/colors.js';
import { PERIOD_KEYS } from '../../shared/config.js';
import { featurePassesHeadwayFilter, routeFilterColourHeadway, type HeadwayFilterPeriod } from '../../shared/routeHeadwayFilter.js';

export interface MapColourCode { routeFilterColourHeadway: typeof routeFilterColourHeadway; featurePassesHeadwayFilter: typeof featurePassesHeadwayFilter; localRouteHeadwayColor: typeof localRouteHeadwayColor }
/** This checkout's rule: the change side's, and the base side's when no base checkout is given. */
export const OWN_MAP_COLOURS: MapColourCode = { routeFilterColourHeadway, featurePassesHeadwayFilter, localRouteHeadwayColor };
export const MAP_COLOUR_PERIODS: readonly HeadwayFilterPeriod[] = ['all', ...PERIOD_KEYS];
export const NO_LINE = 'no line';

/** The colour a row's line has on the map in one part of the day, or NO_LINE. */
export function mapLineColour(code: MapColourCode, props: object, period: HeadwayFilterPeriod): string {
  // The map's own filter at "All" says whether the line is drawn: one with no trips of its own in the part of the day isn't (CIV-6315).
  if (period !== 'all' && !code.featurePassesHeadwayFilter(props, period, Infinity)) return NO_LINE;
  return code.localRouteHeadwayColor(code.routeFilterColourHeadway(props, period), 'default');
}

/** Each part of the day a row's line changes colour, appears or goes, with the figure each side colours by. */
export function rowColourChanges(base: object, change: object, code: { base: MapColourCode; change: MapColourCode }): Array<{ period: HeadwayFilterPeriod; base: string; change: string }> {
  const said = (c: MapColourCode, props: object, period: HeadwayFilterPeriod, colour: string) => (colour === NO_LINE ? colour : `${colour} (reads ${c.routeFilterColourHeadway(props, period) ?? 'no figure'})`);
  return MAP_COLOUR_PERIODS.flatMap(period => {
    const [b, c] = [mapLineColour(code.base, base, period), mapLineColour(code.change, change, period)];
    return b === c ? [] : [{ period, base: said(code.base, base, period, b), change: said(code.change, change, period, c) }];
  });
}

/** A checkout's map colour rule: this one's, or (base side) the one under --base-src. */
export async function loadMapColourCode(srcDir?: string): Promise<MapColourCode> {
  if (!srcDir) return OWN_MAP_COLOURS;
  const from = (file: string) => import(pathToFileURL(resolve(srcDir, file)).href);
  const [filter, colours] = await Promise.all([from('shared/routeHeadwayFilter.ts'), from('shared/colors.ts')]);
  // A base from before the rule existed must not pass as "no change".
  if (!filter.routeFilterColourHeadway || !filter.featurePassesHeadwayFilter || !colours.localRouteHeadwayColor) throw new Error(`${srcDir} has no map colour rule (routeFilterColourHeadway, featurePassesHeadwayFilter, localRouteHeadwayColor)`);
  return { routeFilterColourHeadway: filter.routeFilterColourHeadway, featurePassesHeadwayFilter: filter.featurePassesHeadwayFilter, localRouteHeadwayColor: colours.localRouteHeadwayColor };
}
