import { describe, expect, it } from 'vitest';

// CIV-5240 (Ryan, 2026-12-12, picked 1): route_frequency gives each card line's longest scheduled wait beside its typical one,
// read from the gap spread the card's own range reads (periodGapSpread.high), never a new measure.
const row = (headsign: string, directionId: number, spread?: { low: number; typical: number; high: number; buses: number }) => ({
  routeId: '85', agencySlug: 'yrt', day: 'Sunday', directionId, routeShortName: '85', routeLongName: null, headsign,
  tier: 'infrequent', headway: 42, stretchRole: 'main',
  headwayByPeriod: { midday: 42 }, maxGapByPeriod: { midday: 51 }, headwayByPeriodSustained: { midday: true },
  headwayByHour: { 10: 42, 11: 42, 12: 42, 13: 42, 14: 42 }, departuresByHour: { 10: 1, 11: 2, 12: 1, 13: 2, 14: 1 }, departuresInDay: 20,
  ...(spread ? { periodGapSpread: { midday: spread } } : {}),
});

describe('route_frequency card lines give the longest scheduled wait (CIV-5240)', () => {
  it('names each row line its gap spread\'s longest, and none where the row has no spread', async () => {
    const { cardLinesFor } = await import('./atlasData/cardLines');
    const rows = [row('Leslie Street', 0, { low: 38, typical: 42, high: 51.4, buses: 8 }), row('Napa Valley Drive', 1)];
    const lines = cardLinesFor({ rows } as never, 'midday').flatMap(d => d.lines);
    expect(lines.find(l => l.label.includes('Leslie'))?.longestWaitMinutes, JSON.stringify(lines)).toBe(52); // 51.4, rounded up as the card's own long gap is (CIV-7643; it was 51)
    expect(lines.find(l => l.label.includes('Napa'))?.longestWaitMinutes, JSON.stringify(lines)).toBeUndefined();
  });
});
