import { describe, expect, it } from 'vitest';
import { stopRouteDirectionGap, stopRouteLineHeadway, stopRowHeadway, type StopBranch } from '../stopRowFigures';
import { keepSharedTrips } from '../stopRowStages';
import { joinOwnReads, stopRowsSayThreeTrips } from '../stopThreeTrips';

type Row = Parameters<typeof stopRowsSayThreeTrips>[0][number];

// A stop card row reading its own buses at the stop in the PM peak (TARTA 10 at Superior & Elm: 3:17, 4:47 and 6:17 PM).
const edge: [number, number, number] = [15 * 60 + 17, 18 * 60 + 17, 3];
const row = (figure: number, buses: number, over: Partial<Row> = {}): Row => ({
  rKey: 'a::10', headsign: 'Amazon Rossford', directionId: 0, ownTripsAtStop: true, rowHeadway: figure,
  service: { value: figure, byPeriod: { pmPeak: figure } } as unknown as StopBranch['service'],
  tripsText: `${buses} trips from 3–4 PM and 5–7 PM`, ownRead: { buses, figure, edge }, ...over,
});
const said = (one: Row) => {
  stopRowsSayThreeTrips([one], 'pmPeak');
  return { number: stopRowHeadway(one, 'pmPeak'), words: one.tripsText?.replace(/\u2060/g, '').replace(/\s/g, ' ') };
};

describe('CIV-6924: a stop card row over an hour from 3 buses says its trips', () => {
  it('brings no Shared stretch line with trips, which a row whose number went for another reason still does (CIV-7605)', () => {
    const shared = (figure: number | null) => {
      const fell = { dirKey: '10::0', served: 1, tripsFell: true, sharedTrips: { at: [15 * 60 + 17, 18 * 60 + 17, 4], signs: ['Amazon Rossford', 'Perrysburg'] } };
      const rows = [row(90, 3, { ...fell, rowHeadway: figure, ...(figure == null ? { ownRead: undefined } : {}) } as Partial<Row>), row(90, 4, { ...fell, tripsFell: undefined, headsign: 'Oregon' } as Partial<Row>)];
      stopRowsSayThreeTrips(rows, 'pmPeak');
      keepSharedTrips(new Map([['10', { agencySlug: 'a', shortName: '10', branches: new Map(rows.map(r => [r.headsign, r])) }]]) as unknown as Parameters<typeof keepSharedTrips>[0], 'pmPeak');
      return [stopRowHeadway(rows[0], 'pmPeak'), rows[0].sharedTripsText?.replace(/\u2060/g, '').replace(/\s/g, ' ')];
    };
    expect(shared(90)).toEqual([null, undefined]);
    expect(shared(null)).toEqual([null, '4 trips from 3–7 PM']);
  });
  it('names no hour it doesn\'t know: the row keeps its number where the stop has no times of its own, or times of other buses', () => {
    expect(said(row(80, 3, { ownRead: { buses: 3, figure: 80 } })).number).toBe(80);
    expect(said(row(80, 3, { ownRead: { buses: 3, figure: 80, edge: [15 * 60, 18 * 60, 5] } })).number).toBe(80);
  });
  it('names the hours buses leave this stop, not the last one: TriMet 17 at 2684, weekday evening, leaves at 7:39, 8:59 and 10:20 PM', () => {
    // The row's own hours are read at its last stop, which the 10:20 bus reaches at 11:10, past the evening: "7–10 PM" would leave it out.
    const trimet = (edge?: [number, number, number]) => row(80, 3, {
      rKey: 'trimet::17', headsign: 'NW Everett & 5th', directionId: 1, service: { value: 80, byPeriod: { evening: 80 } } as unknown as StopBranch['service'],
      tripsText: '3 trips from 7–10 PM', ownRead: { buses: 3, figure: 80, edge },
    });
    const shown = (one: Row) => { stopRowsSayThreeTrips([one], 'evening'); return { number: stopRowHeadway(one, 'evening'), words: one.tripsText?.replace(/\u2060/g, '').replace(/\s/g, ' ') }; };
    expect(shown(trimet()).number).toBe(80);
    expect(shown(trimet([19 * 60 + 39, 22 * 60 + 20, 3]))).toEqual({ number: null, words: '3 trips from 7–11 PM' });
  });
  it('says them from the first to the last bus\'s hour at the stop', () => {
    expect(said(row(90, 3))).toEqual({ number: null, words: '3 trips from 3–7 PM' });
    expect(said(row(90, 3, { ownRead: { buses: 3, figure: 90, edge: [15 * 60 + 17, 17 * 60 + 47, 3] } }))).toEqual({ number: null, words: '3 trips from 3–6 PM' });
  });
  it('counts an hour as shown: 61 minutes says its trips (OCTA 79, Sunday morning), 60 keeps its number', () => {
    expect(said(row(61, 3)).number).toBeNull();
    expect(said(row(60.4, 3)).number).toBe(60.4);
  });
  it('says the trips of Omnitrans 2 to Loma Linda at San Bernardino, Saturday 6-9 AM: 6:58, 7:45 and 8:59, 47 and 74 minutes apart', () => {
    const omnitrans = row(61, 3, { rKey: 'omnitrans::2', headsign: 'Loma Linda VA Hospital', service: { value: 61, byPeriod: { amPeak: 61 } } as unknown as StopBranch['service'], tripsText: '3 trips from 6–9 AM', ownRead: { buses: 3, figure: 61, edge: [418, 539, 3] } });
    stopRowsSayThreeTrips([omnitrans], 'amPeak');
    expect(stopRowHeadway(omnitrans, 'amPeak')).toBeNull();
    expect(omnitrans.tripsText?.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' ')).toBe('3 trips from 6–9 AM');
  });
  it('never turns into the no-number word, and leaves Overnight and all day alone', () => {
    expect(said(row(90, 3, { tripsText: 'Irregular' })).number).toBe(90);
    for (const period of ['overnight', 'all'] as const) {
      const one = row(90, 3);
      stopRowsSayThreeTrips([one], period);
      expect(one.rowHeadway).toBe(90);
    }
  });
  it('keeps the number at an hour or less, with a start or end time, with 4 buses, and where patterns are pooled', () => {
    expect(said(row(60, 3)).number).toBe(60);
    expect(said(row(90, 3, { periodText: 'every 90 min from 3:17 PM', wordsAddTime: true })).words).toBe('3 trips from 3–4 PM and 5–7 PM');
    // Its times are known, so only the count of buses keeps the number.
    expect(said(row(90, 4, { ownRead: { buses: 4, figure: 90, edge: [15 * 60 + 5, 18 * 60 + 35, 4] } }))).toMatchObject({ number: 90 });
    expect(said(row(90, 3, { ownRead: { buses: 6, figure: null } })).number).toBe(90);
  });
  it('keeps the number where the row\'s words count other buses', () => {
    expect(said(row(90, 3, { tripsText: '4 trips from 3–7 PM' })).number).toBe(90);
  });
  it('counts its own buses where its words missed some, or another count gave the wait', () => {
    // CTtransit 95 at 1983, Saturday: 3:09, 4:29 and 5:47 PM. SEPTA 63 at 24529, Sunday midday: "every 61" where its own 3 are 92 apart.
    expect(said(row(80, 3, { tripsText: '1 trip from 5–6 PM' }))).toEqual({ number: null, words: '3 trips from 3–7 PM' });
    expect(said(row(61, 3, { ownRead: { buses: 3, figure: 92, edge } })).number).toBeNull();
  });
  it('reads two patterns with the same buses once (GO 12 to Niagara Falls), and adds up others', () => {
    const one = { buses: 3, figure: 61, edge };
    expect(joinOwnReads(joinOwnReads(one, { ...one }), { ...one })?.buses).toBe(3);
    expect(said(row(61, 3, { ownRead: joinOwnReads(one, { ...one }) })).number).toBeNull();
    // Two sets of 3 buses, 124 apart each, 62 together: 6 buses.
    expect(said(row(62, 3, { ownRead: joinOwnReads({ buses: 3, figure: 124 }, { buses: 3, figure: 124 }) })).number).toBe(62);
    expect(joinOwnReads(one, { buses: 3, figure: 90 })?.buses).toBe(6);
    expect(joinOwnReads(one, { buses: 0, figure: null })).toEqual(one);
    expect(joinOwnReads(undefined, undefined)).toBeUndefined();
  });
  it('leaves the route\'s own line as it was: none appears because a row lost its number', () => {
    const rows = [row(90, 3), row(120, 3, { headsign: 'Downtown', ownRead: { buses: 6, figure: null } })];
    const before = stopRouteLineHeadway(rows, 'pmPeak');
    stopRowsSayThreeTrips(rows, 'pmPeak');
    expect(stopRouteLineHeadway(rows, 'pmPeak')).toBe(before);
  });
  it('gives live gaps no number its own waits don\'t fit: NJ Transit to Dover at stop 37, weekday evening, leaves at 7:00, 7:57 and 10:37 PM', () => {
    const dover = (waits?: readonly [number, number]) => row(109, 3, {
      rKey: 'njt::MNE', headsign: 'Dover', service: { value: 109, byPeriod: { evening: 109 } } as unknown as StopBranch['service'],
      tripsText: '3 trips from 7–11 PM', ownRead: { buses: 3, figure: 109, edge: [19 * 60, 22 * 60 + 37, 3] }, ...(waits ? { paceLeftOut: waits } : {}),
    });
    const after = (one: Row) => { stopRowsSayThreeTrips([one], 'evening'); return { gap: stopRouteDirectionGap([one], 'evening'), leftOut: one.numberLeftOut, number: stopRowHeadway(one, 'evening'), words: one.tripsText?.replace(/\u2060/g, '').replace(/\s/g, ' ') }; };
    expect(after(dover([160, 160]))).toEqual({ gap: null, leftOut: 109, number: null, words: '3 trips from 7–11 PM' });
    // Waits that fit the number keep it for the live gap.
    expect(after(dover([112, 112]))).toMatchObject({ gap: 109, number: null });
    expect(after(dover())).toMatchObject({ gap: 109, number: null });
  });
});
