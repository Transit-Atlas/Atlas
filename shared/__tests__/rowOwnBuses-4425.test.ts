import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { ownBusesReading } from '../routeCardRowValue';

// CIV-4425 (Ryan, 2026-12-10, picked 1: "destination rows show only their own buses, never the shared stretch's figure",
// otherwise their trips and hours). NJ Transit 27 to Branch Brook Park read the stretch's every 8 with 5 of its 24 buses,
// at the stretch's measuring stop (Broad St at Camp St).
const stretch = { stops: 20, refStop: 'camp', trips: 60, departuresByHour: { 15: 6, 16: 6, 17: 6, 18: 6 }, rows: { cadence: { pmPeak: 8 } } };
const row = (pmPeak: number, hw?: number) => readCardAtMapStop({
  stretchRole: 'main', headwayByPeriod: { pmPeak: 8 }, departuresByHour: { 15: 6, 16: 6, 17: 6, 18: 6 },
  stopOwnDepartures: { camp: { pmPeak } }, ...(hw != null ? { stopOwnPeriodHeadways: { camp: { pmPeak: hw } } } : {}),
  stretchMeta: { main: stretch, tails: [] },
} as unknown as ShapeProperties);

describe('a destination row reads only its own buses at the card stop (CIV-4425)', () => {
  it('shows its own wait there where 3 or more come and it is longer than the shared figure', () => {
    expect(ownBusesReading(row(5, 31), 'pmPeak', 8)).toEqual({ own: 31 });
  });
  it('shows its trips and hours where too few come there for a number, never the stretch figure', () => {
    const r = ownBusesReading(row(2), 'pmPeak', 8);
    expect(r && 'trips' in r).toBe(true);
  });
  it('leaves a row whose buses are all of the stretch there, and data without own counts, as they are', () => {
    expect(ownBusesReading(row(24, 8), 'pmPeak', 8)).toBeUndefined();
    const { stopOwnDepartures: _, ...plain } = row(5, 31) as unknown as Record<string, unknown>;
    expect(ownBusesReading(plain as unknown as ShapeProperties, 'pmPeak', 8)).toBeUndefined();
  });
});
