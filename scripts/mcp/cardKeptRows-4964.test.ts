import { describe, expect, it, vi } from 'vitest';

// CIV-4964 (#1526): route_frequency's card lines keep a destination row the map-stop reading would drop, as the card does
// (CIV-3676, keepRowsThatWouldGo). Metro Transit 10 Sunday Late: the card's "to Downtown Minneapolis / via Central" row read
// "Irregular" while route_frequency gave no card lines at all. Here the map-stop reading takes Turkey Hill's evening trips away, so its row reads the card's no-number word.
vi.mock('../../shared/routeCardMapStop', () => ({
  readCardAtMapStop: (p: { headsign?: string; departuresByHour?: Record<number, number> }) =>
    p.headsign === 'Turkey Hill' ? { ...p, departuresByHour: { 17: 3, 18: 2 }, headwayByPeriod: {}, maxGapByPeriod: {}, headwayByPeriodSustained: {}, headwayByHour: {} } : p,
}));

const row = (headsign: string, directionId: number, departuresByHour: Record<number, number>) => ({
  routeId: '67', agencySlug: 'mbta', day: 'Weekday', directionId, routeShortName: '67', routeLongName: null, headsign,
  tier: 'infrequent', headway: 37, stretchRole: 'variant',
  headwayByPeriod: { evening: 37 }, maxGapByPeriod: { evening: 38 }, headwayByPeriodSustained: { evening: true },
  headwayByHour: { 19: 37, 20: 37 }, departuresByHour, departuresInDay: 30,
});

describe('route_frequency card lines keep the rows the card keeps (CIV-4964)', () => {
  it('keeps the dropped destination as a line, never with a frequency', async () => {
    const { cardLinesFor } = await import('./atlasData/cardLines');
    const rows = [row('Alewife', 0, { 19: 2, 20: 2, 21: 1 }), row('Turkey Hill', 1, { 17: 3, 18: 2, 19: 1, 20: 1 })];
    const lines = cardLinesFor({ rows } as never, 'evening').flatMap(d => d.lines);
    const turkey = lines.find(l => l.label.includes('Turkey Hill'));
    expect(turkey, JSON.stringify(lines)).toBeDefined();
    expect(turkey!.value).not.toMatch(/every/);
  });
});
