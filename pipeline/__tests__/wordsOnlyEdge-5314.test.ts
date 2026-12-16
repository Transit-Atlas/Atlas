// CIV-5314: new card words for a part of the day never move the map's filter or colours.
import { describe, expect, it } from 'vitest';
import { periodEdge, wordsOnlyEdge } from '../periodEdges.js';
import { classifyPiecePeriod } from '../pieces.js';
import { withoutWordsOnly } from '../../shared/wordsOnlyEdge';
import { mainStretchCoverage } from '../../shared/measuringStop';

const at = (s: string) => s.split(' ').map(x => { const [h, m] = x.split(':').map(Number); return h * 60 + m; });
// DRT 900 eastbound, Saturday evening, at the card's stop.
const DRT = at('19:09 19:25 19:40 19:55 20:10 20:25 20:40 20:55 21:10 21:25 21:42 21:55 22:16 22:55 23:30');
// GO Milton line toward Union, weekday AM peak.
const GO = at('6:25 6:55 7:10 7:25 7:40 7:55 8:10 8:25 8:40 8:55 9:10');
const EVENING = [19 * 60, 23 * 60] as const, AM = [6 * 60, 9 * 60] as const;

describe('words-only readings (CIV-5314)', () => {
  it('names the slower last hour and the slow start, marked as words only', () => {
    expect(periodEdge(DRT, ...EVENING, 39)).toBeNull();
    expect(wordsOnlyEdge(DRT, ...EVENING, 39)).toMatchObject({ every: 17, then: 39, wordsOnly: true });
    expect(periodEdge(GO, ...AM, 30)).toBeNull();
    expect(wordsOnlyEdge(GO, ...AM, 30)).toMatchObject({ from: 415, every: 15, before: 30, wordsOnly: true });
  });
  it('keeps what the piece read before, for the map', () => {
    const piece = classifyPiecePeriod(DRT, ...EVENING, 39)!;
    expect(piece).toMatchObject({ t: 'tail', v: 39, wordsOnly: true });
    const was = (piece as { was: unknown }).was;
    const p = { rowPeriodEdge: { evening: { until: 1, every: 2, wordsOnly: true }, midday: { until: 1, every: 2 } }, pieceReadings: { pieces: [{ periods: { evening: piece } }] } } as never;
    expect(withoutWordsOnly(p)).toEqual({ rowPeriodEdge: { midday: { until: 1, every: 2 } }, pieceReadings: { pieces: [{ periods: { evening: was } }] } });
  });
  it('leaves the filter its figure: the main stretch keeps its longest gap', () => {
    const main = (edge?: object) => ({ stretchMeta: { main: { period: { evening: 39 }, maxGap: { evening: 39 }, ...(edge ? { edge: { evening: edge } } : {}) } } }) as never;
    expect(mainStretchCoverage(main({ until: 1, every: 17, then: 39, wordsOnly: true }), 'evening')).toBe(mainStretchCoverage(main(), 'evening'));
    expect(mainStretchCoverage(main({ until: 1, every: 17, then: 39 }), 'evening')).toBeNull();
  });
});
