import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../cardTypes';
import { routeListDisplay } from '../routeListDisplay';
import { everyLineIsANumber, partPeriodWords } from '../routeListRange';
import { normalizeRouteFilterFeatures } from '../routeFilterNormalize';
import data from './fixtures/short-trips-7034.json';

/** The list's numbers and words for a route-day, from the release with the branches' own readings put back (as beta reads it). */
function list(key: keyof typeof data, change?: (features: Array<{ properties: Record<string, unknown> }>) => void) {
  const [agencySlug, , , period] = key.split('|');
  const features = structuredClone(data[key]) as unknown as Parameters<typeof normalizeRouteFilterFeatures>[0];
  normalizeRouteFilterFeatures(features);
  change?.(features as unknown as Array<{ properties: Record<string, unknown> }>);
  const shown = routeListDisplay(features.map(f => ({ ...f.properties, agencySlug }) as unknown as ShapeProperties), period as TimePeriod);
  return { low: shown.sharedHeadway ?? null, high: shown.headway, words: shown.edgeText ?? null };
}

// CIV-7034 (Atlas-Internal#2194): a route list never names a time that comes only from a direction's short trips.
describe('a list names no time from short trips alone (CIV-7034)', () => {
  it('a range keeps its fast end and drops the short trips\' time (STM 777 Saturday AM: the Casino trips)', () => {
    expect(list('stm|777|Saturday|amPeak')).toEqual({ low: 16, high: 23, words: null });
  });
  it('a short row\'s first bus is not the route\'s (Valley Metro 60 Saturday evening: every 31 min throughout)', () => {
    expect(list('valleymetro|60|Saturday|evening')).toEqual({ low: null, high: 31, words: null });
  });
  it("the later part a short trip's words name goes with its time (TTC 133 and CTtransit 238 weekday midday)", () => {
    expect(list('ttc|133|Weekday|midday')).toEqual({ low: null, high: 12, words: null });
    expect(list('cttransit|238|Weekday|midday')).toEqual({ low: null, high: 10, words: null });
  });
  it('an express that skips stops keeps its time (NJT 192 weekday midday)', () => {
    expect(list('njt|192|Weekday|midday').words).toMatch(/^every 15 min until 9:32\sAM, then every 45–60 min$/);
  });
  it('a branch with a stop of its own keeps its time, as does a line with no longer one running then (Valley Metro 60)', () => {
    const short = (fs: Array<{ properties: Record<string, unknown> }>) => fs.filter(f => f.properties.directionId === 1).sort((a, b) => (a.properties.stopOrder as string[]).length - (b.properties.stopOrder as string[]).length);
    const branch = list('valleymetro|60|Saturday|evening', fs => { const line = short(fs)[0]; line.properties.stopOrder = (line.properties.stopOrder as string[]).map((s, i) => (i === 5 ? 'own' : s)); });
    const alone = list('valleymetro|60|Saturday|evening', fs => { for (const f of short(fs).slice(1)) f.properties.departuresByHour = { 8: 4 }; });
    for (const shown of [branch, alone]) expect(shown.words).toMatch(/8:03\sPM/);
  });
  it('the time stays where a longer line says it too', () => {
    const timed = 'every 16 min from 8:28 AM';
    expect(partPeriodWords([{ h: 16, timed, short: true }, { h: 23 }])).toBeUndefined();
    expect(partPeriodWords([{ h: 16, timed, short: true }, { h: 16, timed }, { h: 23 }])).toBe('every 23 min, then every 16 min from 8:28 AM');
  });
});

// CIV-7034 (Ryan, 2026-12-24, picked 1): a bus that comes about once an hour gives its wait, not "Irregular".
describe("a map's wait of 61 to 69 minutes, close to the card's slowest number (CIV-7034)", () => {
  it('the list gives the wait (NJT 501 weekday midday: the card says 60 both ways)', () => {
    expect(list('njt|501|Weekday|midday')).toEqual({ low: null, high: 62, words: null });
  });
  it("where the card shows a range, the wait is its slow end (GO 94 weekday evening)", () => {
    expect(list('go|94|Weekday|evening')).toEqual({ low: 55, high: 63, words: null });
  });
  it('a branch the card lists with no number of its own keeps the list at "Irregular"', () => {
    const shown = list('njt|501|Weekday|midday', features => {
      const row = features.find(f => f.properties.tier !== 'span')!;
      // Data with no stretch roles, where the card draws such a branch as a row of its own.
      for (const f of features) delete f.properties.stretchRole;
      expect(list('njt|501|Weekday|midday', fs => fs.forEach(f => delete f.properties.stretchRole)).high).toBe(62);
      features.push({ ...row, properties: { ...structuredClone(row.properties), tier: 'span', headsign: 'A branch with a few trips', routeVariant: 'X' } });
    });
    expect(shown).toEqual({ low: null, high: null, words: null });
  });
  it('a gap only the card names keeps the list at "Irregular"', () => {
    const shown = list('njt|501|Weekday|midday', features => features.forEach(f => { f.properties.stretchPeriodWaitAcross = { midday: { every: 60, gap: 75 } }; }));
    expect(shown).toEqual({ low: null, high: null, words: null });
  });
  it('a card line reading "Irregular", or one naming a time, keeps the list at "Irregular" (SEPTA 131 midday, Barrie 400 PM peak)', () => {
    for (const key of ['septa|131|Weekday|midday', 'barrie|400|Weekday|pmPeak'] as const) expect(list(key)).toEqual({ low: null, high: null, words: null });
  });
  it('a direction with no trips then keeps the list at "Irregular" (RTD DASH Sunday evening: "No trips from 7–11 PM" eastbound)', () => {
    const row = { display: () => ({ value: { headway: 60, isLimited: false } }) };
    const card = (hasVisibleRows: boolean, showDirectionSections = true) => ({ showDirectionSections, groups: [
      { hasVisibleRows: true, spanRows: [], shared: null, rows: [row] },
      { hasVisibleRows, spanRows: [], shared: null, rows: hasVisibleRows ? [row] : [] },
    ] }) as unknown as Parameters<typeof everyLineIsANumber>[0];
    expect(everyLineIsANumber(card(true))).toBe(true);
    expect(everyLineIsANumber(card(false))).toBe(false);
    // A card with no direction headings draws no such line.
    expect(everyLineIsANumber(card(false, false))).toBe(true);
  });
});
