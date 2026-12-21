/**
 * CIV-4831 (Ryan, 2026-12-10, picked 1): "A card names up to two long waits ('with two 35 min gaps', 'with gaps of 48 and 58
 * min'); with three or more it names none." Before, a row named its longest gap as "one" gap even with other long waits.
 */
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodTopGaps } from '../routeProperties';
import { rowRuleWords, rowTrips } from '../rowTrips';
import { rowGapWaits } from '../rowHeadwayRules';
import { namedLongWaits } from '../oneLongWait';
import { headwayPeriodShape, withLongGaps } from '../headwayText';
import { readCardAtMapStop } from '../routeCardMapStop';
import fixture from '../../src/utils/__tests__/fixtures/translink-321-weekday-surrey-civ4831.json';

// TransLink 321 weekday toward Surrey Central (release-mxfbqj25, geometry cut): an infrequent row whose Late reads #773's gap
// words "every 26 min, with one 40 min gap". GTFS at King George Blvd @ 96 Ave: gaps 19, 21, 21, 30, 31, 40.
const row = (top?: PeriodTopGaps): ShapeProperties => {
  const p = JSON.parse(JSON.stringify((fixture as unknown as { features: Array<{ properties: ShapeProperties }> }).features[0].properties)) as ShapeProperties;
  return top ? { ...p, periodTopGaps: { ...(p.periodTopGaps ?? {}), late: top } } : p;
};

describe('CIV-4831: a card names up to two long waits, none with three or more', () => {
  it('Ryan\'s words, from the one shared writer', () => {
    expect(withLongGaps('every 23 min', [35, 35])).toBe('every 23 min, with two 35 min gaps');
    expect(withLongGaps('every 32 min', [58, 48])).toBe('every 32 min, with gaps of 48 and 58 min');
    expect(withLongGaps('every 26 min', [40])).toBe(headwayPeriodShape({ every: 26, gap: 40 }));
  });

  it('counts the long waits among the three longest (Calgary 56, exo 793, IndyGo 10)', () => {
    expect(namedLongWaits([35, 35, 20], 23)).toEqual([35, 35]);
    expect(namedLongWaits([58, 48, 30], 32)).toEqual([58, 48]);
    expect(namedLongWaits([40, 40, 30], 15)).toBeNull();
  });

  it('321 weekday Late keeps "every 26 min, with one 40 min gap": 31 is not a long wait beside 26', () => {
    expect(rowTrips(row([40, 31, 30]), 'late').partPeriod).toBe('every 26 min, with one 40 min gap');
  });

  it('two long waits are both named, the same or different', () => {
    expect(rowTrips(row([40, 40, 30]), 'late').partPeriod).toBe('every 26 min, with two 40 min gaps');
    expect(rowTrips(row([40, 39, 30]), 'late').partPeriod).toBe('every 26 min, with gaps of 39 and 40 min');
  });

  it('three long waits name none, and the row keeps its number', () => {
    const t = rowTrips(row([40, 40, 39]), 'late');
    expect(t.partPeriod).toBeUndefined();
    expect(t.value).toBe(26);
    // Words only: every number rule reads the row as it did with one gap's words (the dry run caught rows moving, 2026-12-10).
    // The stop card and word rows act on whether a row has words: they still see the rules' words (dry run 48697986060 moved
    // 29 stop-card figures, GO 25 weekday midday among them, before rowRuleWords).
    expect(rowRuleWords(t)).toBe(rowTrips(row(), 'late').partPeriod);
    const { partPeriod: _w, partPeriodEvery: _e, ruleWords: _r, ...rest } = t;
    const { partPeriod: _w0, partPeriodEvery: _e0, ...before } = rowTrips(row(), 'late');
    expect(rest).toEqual(before);
  });

  it('three own long waits name none, even where the stretch has two (exo L\'Assomption 400 weekday PM peak)', () => {
    const p = { ...row([40, 40, 39]), stretchRole: 'main', stretchPeriodTwoGaps: { late: { every: 26, gaps: [29, 30] } } } as ShapeProperties;
    expect(rowTrips(p, 'late').partPeriod).toBeUndefined();
  });

  it('reads the gaps only where their longest is the gap the words name; older data keeps one gap', () => {
    expect(rowGapWaits(row(), 'late', 26, 40)).toEqual([40]);
    expect(rowGapWaits(row([41, 41, 41]), 'late', 26, 40)).toEqual([40]);
  });

  it('the map-stop reading takes the stretch rows\' gaps with their longest gap', () => {
    const p = row([40, 31, 30]);
    const meta = p.stretchMeta!;
    const tail = { ...meta.tails[0], rows: { cadence: { late: 22 }, longestGap: { late: 30 }, consistent: ['late'], hourly: {}, topGaps: { late: [30, 25, 20] } } };
    const read = readCardAtMapStop({ ...p, stretchRole: 'tail', stretchIndex: 0, stretchMeta: { ...meta, tails: [tail as never, ...meta.tails.slice(1)] } } as ShapeProperties);
    expect(read.maxGapByPeriod?.late).toBe(30);
    expect(read.periodTopGaps?.late).toEqual([30, 25, 20]);
  });

  // CIV-6486 (exo 793 to Terminus Macdonald, weekday midday): rowPeriodGap is the row's own reading at its last stop (32, gaps 48
  // and 58 there: GTFS 2026-12-21 at Terminus Macdonald), while the card's number and longest wait are its stop's (36 with one
  // 58 at Gare Dorion, as the GTFS reads there). The card's gap words come from the card's own stop, never the terminal reading.
  it("an infrequent row's gap words read the card's stop, not its last stop's two-gap reading (CIV-6486)", () => {
    const p = { ...row([40, 31, 30]), rowPeriodGap: { late: { every: 22, gap: 40, gaps: [31, 40] } } } as ShapeProperties;
    for (const branchReadings of [false, true]) {
      expect(rowTrips(p, 'late', { branchReadings }).partPeriod).toBe('every 26 min, with one 40 min gap');
    }
  });
});

