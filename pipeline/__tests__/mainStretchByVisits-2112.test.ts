import { describe, expect, it } from 'vitest';
import { mainStretchRuleFor, type MainStretchByVisits } from '../mainStretchByVisits';
import { type DirectionTrip } from '../tripSets';
import { directionStretches } from '../stretchDirections';
import { agencyProcessOptions } from '../agencyFeeds';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// CIV-3812 (#2112): NJT 126 toward Hoboken. The Port Authority trips via Washington St and the morning local up Willow Ave
// are both regular and share only the drop-off-only terminal, so the shared-stops rule made that one stop the main stretch.
const njt126: MainStretchByVisits = { routeShortName: '126', directionId: 1, reason: 'test', issue: 'https://github.com/Transit-Atlas/Atlas-Internal/issues/1286' };

const trip = (id: string, stops: string[], start: number): DirectionTrip => ({
  tripId: id,
  visits: stops.map((stopId, i) => ({ stopId, minutes: start + i * 2, ...(i === stops.length - 1 ? { final: true } : {}) })),
});
// Washington St: 12 stops then the terminal, every 8 min 6:00-23:00. Willow Ave local: 8 stops then the terminal, every 10 min 6:00-9:00.
const washington = [...Array.from({ length: 12 }, (_, i) => `w${i}`), 'T'];
const willow = [...Array.from({ length: 8 }, (_, i) => `v${i}`), 'T'];
const trips: DirectionTrip[] = [
  ...Array.from({ length: Math.floor((23 * 60 - 6 * 60) / 8) }, (_, i) => trip(`w${i}`, washington, 6 * 60 + i * 8)),
  ...Array.from({ length: 18 }, (_, i) => trip(`v${i}`, willow, 6 * 60 + i * 10)),
];
// A straight line, 400 m between stops, so both patterns are long enough to be branches.
const order = [...washington.slice(0, -1), ...willow.slice(0, -1), 'T'];
const coord = (stopId: string): [number, number] | undefined => {
  const i = order.indexOf(stopId);
  return i < 0 ? undefined : [40.7, -74.0 + i * 0.0047];
};

describe('main stretch by stop visits (CIV-3812, #2112)', () => {
  it('names only its route and direction', () => {
    expect(mainStretchRuleFor([njt126], '126', '1')).toBe('mostVisits');
    expect(mainStretchRuleFor([njt126], '126', '0')).toBe('shared');
    expect(mainStretchRuleFor([njt126], '127', '1')).toBe('shared');
    expect(mainStretchRuleFor(undefined, '126', '1')).toBe('shared');
  });

  it('the shared rule makes the drop-off terminal the main stretch; the named rule reads the busy pattern', () => {
    const shared = directionStretches('126::1::Weekday', trips, coord, trips, 'shared');
    expect(shared.main?.stops).toEqual(['T']);
    const byVisits = directionStretches('126::1::Weekday', trips, coord, trips, mainStretchRuleFor([njt126], '126', '1'));
    expect(byVisits.main?.stops).toEqual(washington);
    expect(byVisits.main?.refStop).not.toBe('T');
  });

  it('the agency config names NJT 126 toward Hoboken, and the setting reaches processing', () => {
    const config = JSON.parse(readFileSync(resolve(__dirname, '../../config/agencies/njt.json'), 'utf8'));
    expect(config.mainStretchByVisits).toEqual([expect.objectContaining({ routeShortName: '126', directionId: 1, issue: njt126.issue })]);
    expect(agencyProcessOptions(config).mainStretchByVisits).toEqual(config.mainStretchByVisits);
  });
});
