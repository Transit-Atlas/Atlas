// Atlas-Internal#1918: the first "no vehicle left off" test (liveEveryVehicleOnCard-1916) never opened a destination, so it missed that Live's
// card hid the rest while one was open. Here the rows both cards draw beside their own (LiveDestinationRows) are rendered with nothing open
// and then with every destination open in turn: each vehicle stays on exactly one row, and the open one's list shows once.
import { cleanup, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { directionSectionGroups, groupsAfterCard, groupVehiclesByDirection, mergeIntoCardRows } from '../../../../../shared/liveGrouping';
import { LiveDestinationRows } from '../LiveDestinationRows';

let seed = 1918;
const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
const pick = <T,>(xs: readonly T[]): T => xs[rand(xs.length)];
const NAMES = ['Humber', 'Long Branch', 'Neville Park', 'York', 'Kingston Rd', 'Roncesvalles'];
type Vehicles = Parameters<typeof groupVehiclesByDirection>[0];

it('every vehicle stays on one row whichever destination is open', () => {
  let opened = 0;
  for (let n = 0; n < 150; n++) {
    const rowKeys = [0, 1].filter(() => rand(4) > 0).map(directionId => ({ key: pick(NAMES), directionId }));
    const vehicles = Array.from({ length: 2 + rand(8) }, (_, i) => ({ id: String(i), routeShortName: '501', agencySlug: 'ttc', directionId: rand(2), headsign: pick(NAMES), lastStop: rand(4) ? { name: 'End' } : null })) as unknown as Vehicles;
    const placed = mergeIntoCardRows(groupVehiclesByDirection(vehicles, new Map()), rowKeys);
    const own = new Set(rowKeys.map(r => r.key).filter(k => placed.has(k)));
    const sections = directionSectionGroups(placed, new Set(rowKeys.map(r => r.key)), new Map(), new Set(rowKeys.map(r => r.directionId)));
    const onOwnRows = [...own].reduce((sum, k) => sum + placed.get(k)!.length, 0);
    for (const openRow of [null, ...placed.keys()]) {
      const rows = (groups: Parameters<typeof LiveDestinationRows>[0]['groups']) => <LiveDestinationRows groups={groups} modeWord="Streetcar" routeShortName="501" routeLongName="Queen" openRow={openRow} onToggle={() => {}} vehicleList={<i data-testid="list" />} />;
      const { container, queryAllByTestId } = render(<>{[...sections.values()].map((g, i) => <div key={i}>{rows(g)}</div>)}{rows(groupsAfterCard(placed, own, sections))}</>);
      const counts = [...container.querySelectorAll('*')].filter(e => !e.children.length && /^\d+ streetcars?$/.test(e.textContent ?? '')).map(e => parseInt(e.textContent!));
      expect({ n, openRow, onCard: onOwnRows + counts.reduce((a, b) => a + b, 0) }).toEqual({ n, openRow, onCard: vehicles.length });
      expect(queryAllByTestId('list')).toHaveLength(openRow != null && !own.has(openRow) ? 1 : 0);
      if (openRow != null) opened++;
      cleanup();
    }
  }
  expect(opened).toBeGreaterThan(300);
});
