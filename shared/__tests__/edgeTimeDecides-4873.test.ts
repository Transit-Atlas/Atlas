import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { rowOwnTreatment, rowStartsOrEndsIn, rowTrips } from '../rowTrips';

// CIV-4873 (Ryan, 2026-12-09, "1": "a row whose schedule starts or ends in the period keeps its figure with the time, even with
// under 4 trips"). Brampton 20 to East Industrial West, weekday evening (release-mxg3fst5): 3 trips of its own, the last at
// 7:55 PM, about every 25 min. It read "Irregular"; it now reads its figure with the time.
const row = JSON.parse(readFileSync(join(__dirname, 'fixtures/brampton-20-weekday-4873.json'), 'utf8')) as ShapeProperties;

describe('the row\'s own start or end time decides the 4-trip rule (CIV-4873)', () => {
  it('Brampton 20 to East Industrial West, weekday evening, keeps its figure with the time', () => {
    const card = readCardAtMapStop(row);
    expect(rowStartsOrEndsIn(card, 'evening')).toMatchObject({ until: 1195 });
    for (const opts of [{}, { branchReadings: true }, { stretch: false }]) {
      expect(rowTrips(card, 'evening', opts)).toMatchObject({ value: 25, partPeriod: 'every 25 min until 7:55 PM' });
    }
  });

  it('without a start or end time the same row reads Irregular, as CIV-2232 says', () => {
    const card = readCardAtMapStop({ ...row, rowPeriodEdge: undefined } as ShapeProperties);
    expect(rowTrips(card, 'evening')).toMatchObject({ value: null, irregularPastHour: true });
  });

  it('rowOwnTreatment reads the same time', () => {
    expect(rowStartsOrEndsIn(row, 'all')).toBeNull();
    const t = rowOwnTreatment(readCardAtMapStop(row), 'evening');
    if (t) expect(t.t).toBe('tail');
  });

  it('nothing reads the exception from the words again', () => {
    const src = readFileSync(join(__dirname, '../rowTrips.ts'), 'utf8');
    expect(src).not.toMatch(/\\b\(from\|until\)\\b/);
  });
});
