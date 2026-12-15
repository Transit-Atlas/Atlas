import { describe, expect, it } from 'vitest';
import { speedNetworkFile, type SpeedFile } from '../liveSpeed';
import { rankNetworkStretches, rankRouteStretches } from '../liveSpeedRank';

// CIV-5937 (Atlas-Internal#1751): network_slow_spots left out TTC 510's 4.8 km/h Queens Quay West to Front St, the stretch
// route_speed ranks slowest: the network file holds measured stretches only, so the stretch next to an unmeasured line end
// was taken for the line end (CIV-4234's rule finds the ends from every stretch, with a figure or not).
describe('network slow spots find line ends as route_speed does (CIV-5937)', () => {
  const stretch = (from: string, to: string, kmh: number | null) => ({
    directionId: 0, fromStopId: from, toStopId: to, metres: 400, weekdays: 5,
    kmh: { amPeak: kmh, midday: kmh, pmPeak: kmh, evening: kmh }, trips: { amPeak: 9, midday: 9, pmPeak: 9, evening: 9 },
    ...(kmh == null ? { notMeasured: 'trips' } : {}), fromName: from, toName: to, coordinates: [[0, 0], [1, 1]] as [number, number][],
  }) as unknown as SpeedFile['stretches'][number];
  // Union Station end unmeasured; Queens Quay W to Front St slowest; Spadina Station end at the other line end.
  const stretches = [stretch('union', 'qqw', null), stretch('qqw', 'front', 4.8), stretch('front', 'king', 9.5), stretch('king', 'spadina', 12)];
  const file: SpeedFile = { schema: 1, agency: 'ttc', route: '510', generatedAt: 'x', timeZone: 'America/Toronto', dates: ['2026-12-01'], directionLabels: { 0: 'North' }, stretches } as SpeedFile;

  it('ranks the same stretches as the route\'s own ranking', () => {
    const net = speedNetworkFile('ttc', [file], () => undefined, 'now');
    const network = rankNetworkStretches(net.routes.map(r => ({ route: r.route, stretches: r.stretches, lineEnds: r.lineEnds })), 'evening');
    const route = rankRouteStretches(stretches, 'evening').slowest;
    expect(network.map(s => s.fromStopId)).toEqual(route.map(s => s.fromStopId));
    expect(network[0]).toMatchObject({ fromStopId: 'qqw', kmh: 4.8 });
  });

  it('the network file names the route\'s true line ends, unmeasured stretches counted', () => {
    expect(speedNetworkFile('ttc', [file], () => undefined, 'now').routes[0].lineEnds).toEqual(['0|spadina', '0|union']);
  });
});
