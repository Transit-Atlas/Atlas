import { describe, expect, it } from 'vitest';
import { closestTripsMinutes, decideDedupe, explainDedupe, isSameLine, isThinNoDaytime, MIN_THIN_REPLACING_DEPARTURES, UNRATED_TIE_CLOSE_TRIPS_MINUTES, type DedupePattern } from '../featureDedupe';
import { MIN_ALL_DAY_TERMINAL_DEPARTURES } from '../headway-utils';

// The dedupe rules in order (#596, #716, #740, #772), each on the case that introduced it.

const pattern = (over: Partial<DedupePattern> = {}): DedupePattern => ({
  hasShape: true, dedupeHeadway: 20, headway: 20, departures: 40, hasDaytime: true, runsInDay: true, runsMidday: true, runsOnRepDay: true, carriesRepDay: true, ...over,
});

describe('decideDedupe', () => {
  it('an empty slot takes any candidate', () => {
    expect(decideDedupe(undefined, pattern({ dedupeHeadway: null }), undefined)).toBe('replace');
  });

  it('step 1: a drawn line always beats a mapless point, whichever is more frequent', () => {
    expect(decideDedupe(pattern(), pattern({ hasShape: false, dedupeHeadway: 5 }), undefined)).toBe('keep');
    expect(decideDedupe(pattern({ hasShape: false, dedupeHeadway: 5 }), pattern({ dedupeHeadway: 60 }), undefined)).toBe('replace');
  });

  it('step 2: the pattern carrying the representative weekday holds the drawn line (cata VE)', () => {
    const monThu = pattern({ dedupeHeadway: 24, runsOnRepDay: true, carriesRepDay: true });
    const fridayOnly = pattern({ dedupeHeadway: 21, runsOnRepDay: false, carriesRepDay: false });
    expect(decideDedupe(monThu, fridayOnly, 'Wednesday')).toBe('keep');
    expect(decideDedupe(fridayOnly, monThu, 'Wednesday')).toBe('replace');
    // Not a Weekday slot: the headway rule decides.
    expect(decideDedupe(monThu, fridayOnly, undefined)).toBe('replace');
    // A thin fragment running on that day is not preferred over a more frequent pattern.
    expect(decideDedupe(pattern({ dedupeHeadway: 20, runsOnRepDay: false }), pattern({ dedupeHeadway: 60, carriesRepDay: false }), 'Wednesday')).toBe('keep');
  });

  it('step 3: a thin pre-dawn result never holds the line against a daytime sample (TTC 100)', () => {
    const preDawn = pattern({ dedupeHeadway: 15, headway: 15, departures: 3, hasDaytime: false });
    const peak = pattern({ dedupeHeadway: 18, headway: 18, departures: 31 });
    expect(isThinNoDaytime(preDawn)).toBe(true);
    expect(decideDedupe(peak, preDawn, undefined)).toBe('keep');
    expect(decideDedupe(preDawn, peak, undefined)).toBe('replace');
    // A daytime block too small to be a sample (CapMetro per-trip shapes) keeps the headway rule.
    const smallBlock = pattern({ dedupeHeadway: 35, headway: 35, departures: MIN_THIN_REPLACING_DEPARTURES - 1 });
    expect(decideDedupe(preDawn, smallBlock, undefined)).toBe('keep');
    expect(decideDedupe(smallBlock, preDawn, undefined)).toBe('replace');
    expect(isThinNoDaytime({ hasDaytime: false, departures: MIN_ALL_DAY_TERMINAL_DEPARTURES })).toBe(false);
  });

  it('step 4: otherwise the better plain-median headway wins; span never beats a rated pattern', () => {
    expect(decideDedupe(pattern({ dedupeHeadway: 20 }), pattern({ dedupeHeadway: 15 }), undefined)).toBe('replace');
    expect(decideDedupe(pattern({ dedupeHeadway: 20 }), pattern({ dedupeHeadway: 20 }), undefined)).toBe('keep');
    expect(decideDedupe(pattern({ dedupeHeadway: 20 }), pattern({ dedupeHeadway: null }), undefined)).toBe('keep');
    expect(decideDedupe(pattern({ dedupeHeadway: null }), pattern({ dedupeHeadway: 60 }), undefined)).toBe('replace');
  });

  it('with the agency setting, an unrated tie goes to the row with more trips whichever arrives first (#2195)', () => {
    // SEPTA 130 Saturday to Frankford-Knights: 2-trip shape 315577 drew the line, 6-trip 315576 was dropped.
    const on = { unratedTieMoreTrips: true };
    const two = pattern({ dedupeHeadway: null, headway: null, departures: 2, dayDepartures: 2, hasDaytime: true, runsInDay: false, runsMidday: false });
    const six = pattern({ dedupeHeadway: null, headway: null, departures: 6, dayDepartures: 6, hasDaytime: true, runsInDay: false, runsMidday: false });
    expect(explainDedupe(two, six, undefined, on)).toEqual({ decision: 'replace', reason: 'headway' });
    expect(explainDedupe(six, two, undefined, on)).toEqual({ decision: 'keep', reason: 'headway' });
    // The row's trips decide, not the pattern's own distinct departures (cttransit 906 showed 6 trips, then 3).
    const moreOwnFewerShown = pattern({ ...two, departures: 9, dayDepartures: 3 });
    expect(decideDedupe(six, moreOwnFewerShown, undefined, on)).toBe('keep');
    // An equal count keeps the incumbent; a rated pattern still beats an unrated one with more trips.
    expect(decideDedupe(six, pattern({ ...six }), undefined, on)).toBe('keep');
    expect(decideDedupe(pattern({ dedupeHeadway: 60, departures: 3, dayDepartures: 3 }), six, undefined, on)).toBe('keep');
    // Earlier steps still decide first: a drawn line keeps the slot from a mapless point with more trips.
    expect(decideDedupe(two, pattern({ ...six, hasShape: false }), undefined, on)).toBe('keep');
  });

  it('CIV-4218: the more-trips kind does not take an unrated tie when its line ends off the other kind, or two of its trips are under 3 minutes apart', () => {
    const on = { unratedTieMoreTrips: true };
    const base = { dedupeHeadway: null, headway: null, hasDaytime: true, runsInDay: false, runsMidday: false };
    const two = pattern({ ...base, departures: 2, dayDepartures: 2, stops: ['a', 'b', 'c', 'd'], closestTripsMinutes: 120 });
    const six = pattern({ ...base, departures: 6, dayDepartures: 6, stops: ['a', 'b', 'c'], closestTripsMinutes: 30 });
    // Plain case: more trips, ends at a stop the other reaches, trips spread out: it takes the slot.
    expect(explainDedupe(two, six, undefined, on)).toEqual({ decision: 'replace', reason: 'headway' });
    // Its line ends at a stop the other kind never reaches: the incumbent keeps the tie.
    expect(decideDedupe(two, pattern({ ...six, stops: ['a', 'b', 'x'] }), undefined, on)).toBe('keep');
    // Two of its own trips arrive less than 3 minutes apart: the incumbent keeps the tie; exactly 3 minutes still takes it.
    expect(UNRATED_TIE_CLOSE_TRIPS_MINUTES).toBe(3);
    expect(decideDedupe(two, pattern({ ...six, closestTripsMinutes: UNRATED_TIE_CLOSE_TRIPS_MINUTES - 1 }), undefined, on)).toBe('keep');
    expect(decideDedupe(two, pattern({ ...six, closestTripsMinutes: UNRATED_TIE_CLOSE_TRIPS_MINUTES }), undefined, on)).toBe('replace');
    // Unknown stops never block it.
    expect(decideDedupe(pattern({ ...two, stops: undefined }), pattern({ ...six, stops: ['x'] }), undefined, on)).toBe('replace');
    expect(closestTripsMinutes([480, 400, 482, 600])).toBe(2);
    expect(closestTripsMinutes([480])).toBeNull();
  });

  it('without the setting, an unrated tie keeps the incumbent as before (#2195)', () => {
    const two = pattern({ dedupeHeadway: null, headway: null, departures: 2, dayDepartures: 2, runsInDay: false, runsMidday: false });
    const six = pattern({ dedupeHeadway: null, headway: null, departures: 6, dayDepartures: 6, runsInDay: false, runsMidday: false });
    expect(decideDedupe(two, six, undefined)).toBe('keep');
    expect(decideDedupe(two, six, undefined, { unratedTieMoreTrips: false })).toBe('keep');
  });
});

describe('decideDedupe step 3b: the midday drawing of the same line (#844, #842)', () => {
  // A 10 km east-west line; about 0.0009 degrees of latitude is 100 m.
  const line = (endLatShift = 0, lonEnd = -79.876): number[][] => [[-80, 43.6], [-79.94, 43.6], [lonEnd, 43.6 + endLatShift]];
  const noMidday = (over: Partial<DedupePattern> = {}) => pattern({ dedupeHeadway: 33, headway: 33, departures: 15, runsMidday: false, line: line(), ...over });
  const midday = (over: Partial<DedupePattern> = {}) => pattern({ dedupeHeadway: 35, headway: 35, departures: 12, line: line(), ...over });

  it('the midday pattern takes and keeps the slot from a no-midday drawing of the same line (Lethbridge 4)', () => {
    expect(decideDedupe(noMidday(), midday(), undefined)).toBe('replace');
    expect(decideDedupe(midday(), noMidday(), undefined)).toBe('keep');
  });

  it('two platforms of one terminal are the same line; another terminal is not (REM A3, Brantford 3073)', () => {
    expect(isSameLine(line(), line(0.0001))).toBe(true);
    expect(isSameLine(line(), line(0.0018))).toBe(false);
    expect(decideDedupe(noMidday(), midday({ line: line(0.0018) }), undefined)).toBe('keep');
  });

  it('a longer peak-only line keeps its own geometry (#728)', () => {
    expect(decideDedupe(noMidday({ line: line(0, -79.7) }), midday(), undefined)).toBe('keep');
  });

  it('a midday block reading more than 20% off the other pattern is not the same service (CapMetro 337)', () => {
    expect(decideDedupe(noMidday({ dedupeHeadway: 30, headway: 30 }), midday({ dedupeHeadway: 38, headway: 38, departures: 9 }), undefined)).toBe('keep');
  });

  it('the midday side must be a real sample', () => {
    expect(decideDedupe(noMidday(), midday({ departures: MIN_THIN_REPLACING_DEPARTURES - 1 }), undefined)).toBe('keep');
  });
});

describe('a pattern with no departure 09:00-19:00 never holds the slot against a midday one (#877)', () => {
  const base = { hasShape: true, runsOnRepDay: true, carriesRepDay: true };
  // TTC 86 Saturday to Kennedy: 58 trips mornings and evenings (every 8, an AM-peak value, no
  // departure 9-19h) against 69 trips all day (every 10 at midday).
  const morningEvening = { ...base, dedupeHeadway: 8, headway: 8, departures: 25, hasDaytime: false, runsInDay: true, runsMidday: false };
  const allDay = { ...base, dedupeHeadway: 10, headway: 10, departures: 69, hasDaytime: true, runsInDay: true, runsMidday: true };
  it('replaces it and keeps the all-day pattern against it', () => {
    expect(decideDedupe(morningEvening, allDay, undefined)).toBe('replace');
    expect(decideDedupe(allDay, morningEvening, undefined)).toBe('keep');
  });
  it('still lets a midday pattern of a thin block lose on headway (CapMetro per-trip shapes)', () => {
    const thinMidday = { ...allDay, departures: 5 };
    expect(decideDedupe(morningEvening, thinMidday, undefined)).toBe('keep');
  });
});

describe('explainDedupe names the rule that decided (CIV-208)', () => {
  it('names the step under which the incumbent held, else the step the candidate won, else headway', () => {
    expect(explainDedupe(undefined, pattern(), undefined)).toEqual({ decision: 'replace', reason: 'empty-slot' });
    expect(explainDedupe(pattern(), pattern({ hasShape: false, dedupeHeadway: 5 }), undefined)).toEqual({ decision: 'keep', reason: 'drawn-over-mapless' });
    // TTC 86 Saturday to Kennedy (#877): the all-day shape takes the slot from the morning-and-evening one.
    const morningEvening = pattern({ dedupeHeadway: 8, headway: 8, departures: 25, hasDaytime: false, runsMidday: false });
    const allDay = pattern({ dedupeHeadway: 10, headway: 10, departures: 69 });
    expect(explainDedupe(morningEvening, allDay, undefined)).toEqual({ decision: 'replace', reason: 'midday-over-no-daytime' });
    expect(explainDedupe(allDay, morningEvening, undefined)).toEqual({ decision: 'keep', reason: 'midday-over-no-daytime' });
    expect(explainDedupe(pattern({ dedupeHeadway: 20 }), pattern({ dedupeHeadway: 15 }), undefined)).toEqual({ decision: 'replace', reason: 'headway' });
    expect(explainDedupe(pattern({ dedupeHeadway: 15 }), pattern({ dedupeHeadway: 15 }), undefined)).toEqual({ decision: 'keep', reason: 'headway' });
  });
});

describe('decideDedupe: a rush-hour-only pattern competes unrated against any other (#720)', () => {
  const line = (lonEnd = -79.876): number[][] => [[-80, 43.6], [-79.94, 43.6], [lonEnd, 43.6]];
  const allDay = pattern({ dedupeHeadway: 60, headway: 60, departures: 17, line: line() });
  const peak = (over: Partial<DedupePattern> = {}) => pattern({ dedupeHeadway: 10, headway: 10, departures: 26, runsMidday: false, rushHourOnly: true, line: line(), ...over });

  it('the all-day pattern keeps and takes the slot whichever arrives first', () => {
    expect(explainDedupe(allDay, peak(), undefined)).toEqual({ decision: 'keep', reason: 'headway' });
    expect(explainDedupe(peak(), allDay, undefined)).toEqual({ decision: 'replace', reason: 'headway' });
    // A shorter (short turn) or longer (MBTA 7 City Point) peak pattern does not take it either.
    expect(decideDedupe(allDay, peak({ line: line(-79.9) }), undefined)).toBe('keep');
    expect(decideDedupe(allDay, peak({ line: line(-79.7) }), undefined)).toBe('keep');
  });

  it('two rush-hour-only patterns, or patterns not marked rush-hour-only, keep the headway rule', () => {
    expect(decideDedupe(peak({ dedupeHeadway: 20, headway: 20 }), peak(), undefined)).toBe('replace');
    expect(decideDedupe(allDay, peak({ rushHourOnly: false, line: line(-79.9) }), undefined)).toBe('replace');
  });

  it('against a pattern rated nowhere in the day, the rush-hour pattern keeps its rating, whichever arrives first (#1174)', () => {
    // Pittsburgh G3 inbound: 2 PM trips with no headway and no period value, 5 AM trips every 30.
    const unratedPm = pattern({ dedupeHeadway: null, headway: null, departures: 2, runsInDay: false, runsMidday: false, line: line(-79.9) });
    expect(explainDedupe(unratedPm, peak({ dedupeHeadway: 30, headway: 30 }), undefined)).toEqual({ decision: 'replace', reason: 'headway' });
    expect(explainDedupe(peak({ dedupeHeadway: 30, headway: 30 }), unratedPm, undefined)).toEqual({ decision: 'keep', reason: 'headway' });
    // A pattern with a period value somewhere in the day still counts as rated (#720 holds).
    const partDay = pattern({ dedupeHeadway: null, headway: null, departures: 12, runsInDay: true, runsMidday: true, line: line() });
    expect(decideDedupe(partDay, peak(), undefined)).toBe('keep');
  });
});
