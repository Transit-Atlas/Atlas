import { describe, expect, it } from 'vitest';
import type { PeriodKey } from '../config';
import type { ShapeProperties } from '../cardTypes';
import { routeListCellText } from '../effectiveHeadway';
import { LISTS_KEPT_AS_MAIN, stampTimetableFile, type KeptList } from '../listsKeptAsMain';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import { routeReading } from '../routeReading';
import fixtures from './fixtures/lists-kept-as-main-6520.json';

// Dry run 51836526045's files, cut to the fields a list reads. `main` is what fdc676b492 says on the same timetable; `unnamed` is what the list says without its name.
const names = LISTS_KEPT_AS_MAIN as Map<string, KeptList>;
/** The timetable files dry run 51836526045 read (builtFrom.feed). */
const FILES: Record<string, string> = { 'mta-flint': 'fb1bd2dccbff427b', trimet: 'f64773674c42673a', 'pace-bus': '308111fd61fbac1d' };
function rows(key: string, file: string | undefined = FILES[key.split('::')[0]]): ShapeProperties[] {
  const features = structuredClone(fixtures[key as keyof typeof fixtures].features) as unknown as GeoJSON.Feature[];
  stampTimetableFile(features, key.split('::')[0], file);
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
  it.each([...names].filter(([, kept]) => typeof kept === 'object').map(([key]) => key))('%s: a new timetable file drops the written-out words, even where its line comes out the same (CIV-7592)', key => {
    const list = (file: string | undefined) => routeListCellText(routeReading(rows(key, file), key.split('|')[2] as PeriodKey).list)?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
    const { main, unnamed } = fixtures[key as keyof typeof fixtures];
    expect(list(FILES[key.split('::')[0]])).toBe(main);
    expect(list('0123456789abcdef')).toBe(unnamed);
    // A file the build can't identify is a new one; rows from before CIV-7592 name none.
    expect(list('unknown')).toBe(unnamed);
    const before = rows(key).map(d => ({ ...d, timetableFile: undefined }));
    expect(routeListCellText(routeReading(before, key.split('|')[2] as PeriodKey).list)?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toBe(main);
  });
  it('the build writes the file only on the routes whose words are written out', () => {
    const made = [{ routeId: '6' }, { routeId: '8' }, { routeId: '6', stopId: '1' }].map(properties => ({ properties: properties as Record<string, unknown> }));
    stampTimetableFile(made, 'trimet', 'abc');
    expect(made.map(f => f.properties.timetableFile)).toEqual(['abc', undefined, undefined]);
    stampTimetableFile(made, 'trimet', undefined);
    expect(made[0].properties.timetableFile).toBe('unknown');
  });
  it('leaves another day of the same route alone (COLTS 41, Saturday)', () => {
    const key = 'colts::41|Weekday|midday';
    const saturday = rows(key).map(d => ({ ...d, day: 'Saturday' }) as unknown as ShapeProperties);
    expect(routeListCellText(routeReading(saturday, 'midday').list)?.replace(/[\u2060\u00a0]/g, ' ')).toBe(withoutName(key, () => words(key)));
  });
});
