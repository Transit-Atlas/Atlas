// Atlas-Internal#1918: with the 501's "to Neville Park" open, Live's card left out the 6 streetcars to Long Branch, which Studio's card listed
// at the same moment. The route has a Long Branch row at another hour, so it got no place in its direction's section, and the list after
// the card was dropped while any other destination was open.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { LiveVehicle } from '../../../../context/LiveVehiclesMapOverlay';
import { useLiveRowModel } from '../useLiveRowModel';

const car = (id: string, directionId: number, headsign: string) => ({ id, directionId, headsign, lastStop: { name: headsign } }) as unknown as LiveVehicle;
const groups = new Map([['Humber', [car('1', 0, 'Humber')]], ['Long Branch', [car('2', 0, 'Long Branch'), car('3', 0, 'Long Branch')]], ['Neville Park', [car('4', 1, 'Neville Park')]]]);

it("a destination whose own row isn't drawn at this hour sits in its direction's section", () => {
  const { result } = renderHook(() => useLiveRowModel({
    selectedRoute: 'ttc::501', selectedGroup: { agencySlug: 'ttc', routeShortName: '501' } as never, vehiclesByDirection: groups, selectedRouteModeWord: 'Streetcar',
    routeCard: { currentRoute: { directions: [{ headsign: 'Humber' }, { headsign: 'Long Branch' }, { headsign: 'Neville Park' }] } } as never,
    canGroupByDirection: true, directionLabels: new Map(), setSelectedDirection: () => {},
    cardRows: [{ key: 'Humber', directionId: 0 }, { key: 'Neville Park', directionId: 1 }], drawnDirections: new Set([0, 1]),
  }));
  expect([...result.current.sectionGroups].map(([d, g]) => [d, g.map(([k, v]) => `${k} ${v.length}`)])).toEqual([[0, ['Long Branch 2']]]);
});

it("the destinations after the card's rows don't depend on which one is open", () => {
  const src = readFileSync(join(import.meta.dirname, '..', '..', 'LiveVehicles.tsx'), 'utf8');
  expect(src).toMatch(/const ownRows = onRows && selectedGroup\.vehicles\.length > 0 && canGroupByDirection;/);
  expect(src).toContain('{ownRows ? (open.length > 0 && <SidebarCardSection>{destinationRows(open)}</SidebarCardSection>)');
});
