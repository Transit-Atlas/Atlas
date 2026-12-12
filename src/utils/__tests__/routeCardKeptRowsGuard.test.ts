import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, reportRowValueText } from '../../../shared/routeCardRows';
import { keepRowsThatWouldGo, keptRowWords } from '../../../shared/routeCardKeptRows';
import { stopRunsOnlyText } from '../../../shared/noticeCopy';

// CIV-3676 (Ryan, 2026-12-03, picked 1): a row the map-stop reading would drop stays, reading "2 trips from 7–9 PM", his
// CIV-3421 wording through the stop card's own copy ("2 trips from 7-9 but bolded same style as every 29 until 804 etc").
// MBTA 67 toward Turkey Hill, weekday evening: 1 trip at 7–8 PM and 1 at 8–9 PM.
const feature = (headsign: string, departuresByHour: Record<number, number>, over: Record<string, unknown> = {}) => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
  properties: {
    routeId: '67', agencySlug: 'mbta', day: 'Weekday', directionId: 0, routeShortName: '67', routeLongName: null, headsign,
    tier: 'infrequent', headway: 37, stretchRole: 'variant',
    headwayByPeriod: { evening: 37 }, maxGapByPeriod: { evening: 38 }, headwayByPeriodSustained: { evening: true },
    headwayByHour: { 19: 37, 20: 37 }, departuresByHour, departuresInDay: 30,
    ...over,
  },
}) as unknown as GeoJSON.Feature;

/** Without the word joiners and no-break spaces that keep the hours on one line. */
const plain = (text: string) => text.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' ');

const turkeyHill = feature('Turkey Hill', { 17: 3, 18: 2, 19: 1, 20: 1 }, { directionId: 1 });
const modelOf = (features: GeoJSON.Feature[]) => {
  const route = buildCurrentRoute('mbta::67', { mbta: { type: 'FeatureCollection', features } }, 'Weekday', 'evening')!;
  const groups = buildDirectionGroups(route, 'evening');
  return buildRouteCardModel({ directions: route.directions, routeShortName: '67', routeLongName: null, directionGroups: groups, period: 'evening', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
};

describe('kept route card rows (CIV-3676)', () => {
  it('read their trips and hours in the stop card\'s words', () => {
    const words = keptRowWords(turkeyHill.properties as unknown as ShapeProperties, 'evening', 'Irregular');
    expect(words).toBe(stopRunsOnlyText('7–9 PM', 2));
    expect(plain(words)).toBe('2 trips from 7–9 PM');
  });

  it('read the card\'s no-number word where no trips run at the map\'s stop', () => {
    const none = feature('Turkey Hill', { 17: 3 });
    expect(keptRowWords(none.properties as unknown as ShapeProperties, 'evening', 'Irregular')).toBe('Irregular');
  });

  it('a row that would go stays in its direction and never reads "every N"', () => {
    const today = modelOf([feature('Alewife', { 19: 2, 20: 2, 21: 1 }), turkeyHill]);
    const atMap = modelOf([feature('Alewife', { 19: 2, 20: 2, 21: 1 })]);
    const kept = keepRowsThatWouldGo(atMap, today, 'evening');
    const rows = kept.groups.flatMap(g => g.rows).filter(r => (r as { kept?: boolean }).kept);
    expect(rows).toHaveLength(1);
    expect(rows[0].feature.headsign).toBe('Turkey Hill');
    expect(reportRowValueText(rows[0])).toBe(stopRunsOnlyText('7–9 PM', 2));
    expect(plain(reportRowValueText(rows[0]))).toBe('2 trips from 7–9 PM');
    for (const row of rows) expect(reportRowValueText(row)).not.toMatch(/every/);
  });

  it('takes its words from noticeCopy only, never hand-typed', () => {
    const src = readFileSync(`${__dirname}/../../../shared/keptRowWords.ts`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(src).toMatch(/stopRunsOnlyText\(/);
    expect(src).not.toMatch(/['"`][^'"`]*\b(trips? from|every \d|Runs only)\b/);
  });
});
