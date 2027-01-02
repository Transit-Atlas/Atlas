// CIV-6452: the dry-run compare prints a stop card row as the card shows it, so a compare read matches the screen.
import { describe, expect, it } from 'vitest';
import { headwayAboutRange } from '../../../shared/headwayText';
import { stopRowWords } from '../../../shared/stopRowText';
import { stopCardLineText, stopRouteLines } from '../../../shared/stopCardLines';
import type { TimePeriod } from '../../../shared/cardTypes';
import type { StopBranch } from '../../../shared/stopRoutes';

/** The lines one destination's row gives, as the card and the compare both read them. */
const words = (branch: Partial<StopBranch>, figure: number | null, period: TimePeriod) => stopRouteLines({
  shortName: '60', longName: '', period, branches: [{ rKey: 'a::60', headsign: 'Harbour', directionId: 0, service: {}, rowHeadway: figure, ...branch } as unknown as StopBranch],
}).map(line => stopCardLineText(line));

describe('a compare row reads as the card shows it', () => {
  it('a row with a number never carries trip words or "Irregular" beside it (BART Yellow, weekday late: "every 20")', () => {
    expect(words({ tripsText: 'Irregular' }, 20, 'late')).toEqual(['every 20 min']);
  });
  it('a shared stretch is never added to a row (Bee-Line 60 at 351: its own line, then the destination)', () => {
    const edge = 'every 30 min from 7:36 AM';
    expect(words({ periodText: edge, tripsText: 'Irregular', sharedEdge: { text: edge, every: 30 } }, null, 'amPeak')).toEqual([edge, edge]);
  });
  it('a shared stretch line kept for its trips is listed with them (CIV-7605)', () => {
    const row = (headsign: string) => ({ rKey: 'a::113', headsign, directionId: 1, service: {}, rowHeadway: null, tripsText: '2 trips from 3–5 PM', sharedTripsText: '9 trips from 3–7 PM' } as unknown as StopBranch);
    expect(stopRouteLines({ shortName: '113', longName: '', period: 'pmPeak', branches: [row('Dunellen'), row('Parkway')] }).map(l => [l.kind, stopCardLineText(l)]))
      .toEqual([['shared', '9 trips from 3–7 PM'], ['destination', '2 trips from 3–5 PM'], ['destination', '2 trips from 3–5 PM']]);
  });
  it('a row with no number reads its trips, or Irregular where it has none by hour', () => {
    expect(words({ tripsText: '2 trips from 7–9 AM' }, null, 'amPeak')).toEqual(['2 trips from 7–9 AM']);
    expect(words({}, null, 'amPeak')).toEqual(['Irregular']);
  });
  it('the card and the compare read one function', () => {
    expect(stopRowWords({ hw: 20, tripsText: 'Irregular' }, 'late')).toEqual({ limited: false, label: undefined });
  });
  it('prints a range whose buses come unevenly with both its ends, not its longest wait alone (CIV-7566, Brampton 1)', () => {
    expect(words({ uneven: { low: 26, longest: 44 } }, 26, 'amPeak')).toEqual([headwayAboutRange(26, 44)]);
    expect(words({ uneven: 'no number', tripsText: '3 trips from 6–9 AM' }, 26, 'amPeak')).toEqual(['3 trips from 6–9 AM']);
  });
});
