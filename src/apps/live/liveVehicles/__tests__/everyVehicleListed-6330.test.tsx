// CIV-6330 (Ryan, "1 and next": list them all on both): an open destination lists every vehicle on Live as in Studio, and a vehicle opens from it.
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { LiveVehicle } from '../../../../context/LiveVehiclesMapOverlay';
import { LiveVehicleList } from '../LiveVehicleList';
import { useVehicleList } from '../useVehicleList';

const cars = Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, vehicleLabel: String(4500 + i), status: 'no_data', speedKmh: null })) as unknown as LiveVehicle[];

it('lists all 30 vehicles of the open destination, each one opening, with none counted as "other vehicles"', () => {
  const { result } = renderHook(() => useVehicleList({ destination: 'Humber', vehiclesByDirection: new Map([['Humber', cars]]), listVehicles: [], selectedGroup: null, routeLayer: () => undefined, selectedRoute: 'ttc::501', selectedDirection: 'Humber' }));
  expect(result.current.allListed).toHaveLength(30);
  const open = vi.fn();
  render(<LiveVehicleList vehicles={result.current.allListed} colorMode={'light' as never} selectedRouteModeWord="Streetcar" onVehicleClick={open} />);
  expect(screen.queryByText(/other vehicle/)).toBeNull();
  for (const c of cars) fireEvent.click(screen.getByText(new RegExp(String((c as unknown as { vehicleLabel: string }).vehicleLabel))));
  expect(open.mock.calls.map(([v]) => v.id)).toEqual(cars.map(c => c.id));
});
