import { describe, expect, it } from 'vitest';
import { liveCardDirections, liveCardRowKeys } from './liveScheduledHeadway';
import { cardRowKey, directionSectionGroups, groupsAfterCard, groupVehiclesByDirection, mergeIntoCardRows } from './liveGrouping';

// Atlas-Internal#1916: Live's card left out 3 of the 8 buses on MiWay's 101. Every vehicle the feed gives for an open route is on
// its card exactly once (a row, its direction's section, or the list after), whatever its agency names or leaves out. Every mix of
// what a feed and a schedule can give is tried, 4,000 routes from a fixed seed. The one exception is Ryan's own: a vehicle with no
// destination and no direction gets no row (CIV-3158 follow-up); it stays on the map.
let seed = 1916;
const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
const pick = <T,>(xs: readonly T[]): T => xs[rand(xs.length)];
const NAMES = ['Finch', 'Finch West', 'Union Station', 'Union', 'Kipling via Dixon', 'Main & Queen'];
type Vehicles = Parameters<typeof groupVehiclesByDirection>[0];

describe("every vehicle of an open route is on its card once", () => {
  it('for every mix of named and unnamed rows, directions and destinations', () => {
    let sections = 0, after = 0, both = 0;
    for (let n = 0; n < 4000; n++) {
      const named = rand(3) > 0;
      // A card naming no destination (CIV-7056): one row for each direction it draws, or one row standing for both.
      const unnamedRows = !named && rand(3) === 0;
      const dirs = unnamedRows ? pick([[0], [1], [0, 1]]) : pick([[], [0], [1], [0, 1]]);
      const groups = dirs.map(dirId => ({ dirId, spanRows: [], rows: Array.from({ length: unnamedRows ? 1 : 1 + rand(3) }, () => ({ feature: { directionId: dirId, headsign: named && rand(5) > 0 ? pick(NAMES) : null } })) }));
      const model = { groups, unnamedRows } as never;
      const vehicles = Array.from({ length: 1 + rand(9) }, (_, i) => ({ id: String(i), routeShortName: '1', directionId: pick([0, 1, 0, 1, null]), headsign: named && rand(4) > 0 ? pick(NAMES) : null, lastStop: rand(3) ? { name: pick(NAMES) } : null })) as unknown as Vehicles;
      const labels = new Map(named ? [0, 1].filter(() => rand(2)).map(d => [d, pick(NAMES)] as const) : []);

      const rowKeys = liveCardRowKeys(model, '1');
      const placed = mergeIntoCardRows(groupVehiclesByDirection(vehicles, labels), rowKeys);
      // The rows the card draws, each asked for its vehicles the way both cards ask.
      const claimed = new Set(groups.flatMap(g => g.rows).map(r => cardRowKey(r.feature, '1', k => rowKeys.some(x => x.key === k))).filter((k): k is string => !!k && placed.has(k)));
      const bySection = directionSectionGroups(placed, new Set(rowKeys.map(r => r.key)), labels, liveCardDirections(model));
      const rest = groupsAfterCard(placed, claimed, bySection);
      // A section is seen only where the card draws its direction.
      const inDrawn = [...bySection].filter(([d]) => dirs.includes(d)).flatMap(([, g]) => g);
      const shown = [...[...claimed].flatMap(k => placed.get(k)!), ...inDrawn.flatMap(([, v]) => v), ...rest.flatMap(([, v]) => v)].map(v => v.id).sort();
      const expected = vehicles.filter(v => v.headsign != null || v.directionId != null).map(v => v.id).sort();
      const missing = expected.filter(id => !shown.includes(id));
      expect({ n, missing, twice: shown.length - new Set(shown).size }).toEqual({ n, missing: [], twice: 0 });
      sections += inDrawn.length; after += rest.length; if (unnamedRows && dirs.length === 1 && vehicles.some(v => v.directionId === 1 - dirs[0])) both++;
    }
    expect(Math.min(sections, after, both)).toBeGreaterThan(100); // each kind of place was really tried
  });
});
