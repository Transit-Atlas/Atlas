import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../config';
import type { ShapeProperties } from '../cardTypes';
import { routeListCellText } from '../effectiveHeadway';
import { LISTS_KEPT_AS_MAIN, type KeptList } from '../listsKeptAsMain';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { routeReading } from '../routeReading';
import fixtures from './fixtures/lists-kept-as-main-6520.json';

// Dry run 51836526045's files, cut to the fields a list reads. `main` is what fdc676b492 says on the same timetable; `unnamed` is what the list says without its name.
const names = LISTS_KEPT_AS_MAIN as Map<string, KeptList>;
function rows(key: string): ShapeProperties[] {
  const features = structuredClone(fixtures[key as keyof typeof fixtures].features) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(features);
  return features.map(f => f.properties as unknown as ShapeProperties);
}
const read = (key: string) => routeReading(rows(key), key.split('|')[2] as PeriodKey);
const words = (key: string) => routeListCellText(read(key).list)?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
function withoutName<T>(key: string, of: () => T): T {
  const kept = names.get(key)!;
  names.delete(key);
  try { return of(); } finally { names.set(key, kept); }
}

describe('the route list lines that keep main\'s words, by name (CIV-6520)', () => {
  it.each([...names.keys()])('%s says what main says, and would not without its name', key => {
    const { main, unnamed } = fixtures[key as keyof typeof fixtures];
    expect(words(key)).toBe(main);
    expect(withoutName(key, () => words(key))).toBe(unnamed);
    expect(unnamed).not.toBe(main);
  });
  it.each([...names.keys()])('%s changes only the list: the map, the filter and the pipeline read the same wait', key => {
    const now = read(key), before = withoutName(key, () => { const r = read(key); return { filter: r.filterDisplay, wait: r.wait }; });
    expect({ filter: now.filterDisplay, wait: now.wait }).toEqual(before);
  });
  it('written-out words go once a new timetable changes the line they replace (TriMet 6, weekday evening)', () => {
    const key = 'trimet::6|Weekday|evening', kept = names.get(key) as Exclude<KeptList, string>;
    names.set(key, { ...kept, insteadOf: 'every 34 min' });
    try { expect(words(key)).toBe('every 33 min'); } finally { names.set(key, kept); }
  });
  it('leaves another day of the same route alone (COLTS 41, Saturday)', () => {
    const key = 'colts::41|Weekday|midday';
    const saturday = rows(key).map(d => ({ ...d, day: 'Saturday' }) as unknown as ShapeProperties);
    expect(routeListCellText(routeReading(saturday, 'midday').list)?.replace(/[\u2060\u00a0]/g, ' ')).toBe(withoutName(key, () => words(key)));
  });
});
