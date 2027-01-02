import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { stopCardLineText, stopRouteLines } from '../stopCardLines';
import { attachStopEdges, type AgencyStopEdges } from '../stopEdges';
import { buildStopRoutes } from '../stopRoutes';

// CIV-7593 (Strategy, 2027-01-02): TransLink 405 to Five Road via Vulcan Way, weekday 6-9 AM. The real rows of dry run 53065396941, cut to these stops.
const { features, file } = JSON.parse(readFileSync(new URL('./fixtures/translink-405-weekday.json', import.meta.url), 'utf8')) as { features: GeoJSON.Feature[]; file: AgencyStopEdges };
const card = (stop: string) => {
  const [r] = buildStopRoutes({
    siblingIdsByAgency: { translink: new Set([stop]) }, routesByAgency: { translink: new Set(features.map(f => String(f.properties!.routeId))) },
    layers: { translink: { type: 'FeatureCollection', features: attachStopEdges(structuredClone(features), file, [stop]) } }, stationsByAgency: { translink: new Map() }, day: 'Weekday', period: 'amPeak',
  });
  return stopRouteLines({ branches: r.branches, shortName: r.shortName, longName: r.longName, period: 'amPeak' })
    .map(l => [l.kind === 'shared' ? 'Shared stretch' : l.branch?.headsign, stopCardLineText(l).replace(/\u2060/g, '').replace(/\u00a0/g, ' ')]);
};

it.each(['10112', '11564', '6772', '6773', '6774', '6775', '6776'])('TransLink 405 at %s: 4 buses go via Vulcan Way (7:10, 7:40, 8:17 and 8:47 at 10112), and the 6:09 is on the Five Road line alone', stop => {
  expect(card(stop)).toEqual([['Five Road via Vulcan Way', '4 trips from 7–9 AM'], ['Five Road', '1 trip from 6–7 AM']]);
});

it('leaves the next stop along, 6771, as it is', () => {
  expect(card('6771')).toEqual([['Five Road via Vulcan Way', 'At 6:08 AM, then every 37 min from 7:09 AM'], ['Five Road', '1 trip from 6–7 AM']]);
});
