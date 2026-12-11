import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardGapsByDirection } from './atlasData/stopsNear';
import { stopRouteLineHeadway, stopRowHeadway, type StopBranch, type StopRoute } from '../../shared/stopRoutes';

// CIV-4975 (#2345): stop_now judges live gaps against the stop card's figure, through the shared reader.
const branch = (atStop: number, own: number, extra: Partial<StopBranch> = {}): StopBranch => ({
  rKey: 'ttc::504', headsign: 'Broadview', directionId: 0,
  service: { value: atStop, byPeriod: { midday: atStop }, provenance: 'stop-specific' } as StopBranch['service'],
  rowHeadway: own, ...extra,
});
const route = (branches: StopBranch[], extra: Partial<StopRoute> = {}) => ({ shortName: '504', longName: 'King', branches, ...extra }) as unknown as StopRoute;

describe('stop_now reads the stop card’s figure (CIV-4975)', () => {
  it('takes a direction’s one row as the card shows it, and its line figure where it has several', () => {
    const one = branch(6, 9);
    const two = [branch(8, 12, { headsign: 'Dundas West', directionId: 1 }), branch(8, 12, { headsign: 'Roncesvalles', directionId: 1 })];
    const gaps = cardGapsByDirection([route([one, ...two])], 'midday');
    expect(gaps.get('504')?.get(0)).toBe(stopRowHeadway(one, 'midday'));
    expect(gaps.get('504')?.get(1)).toBe(stopRouteLineHeadway(two, 'midday'));
    expect(gaps.get('King')).toBe(gaps.get('504'));
  });
  it('gives no figure for a route the card shows without a number', () => {
    expect(cardGapsByDirection([route([], { noNumber: { text: 'Irregular' } } as Partial<StopRoute>)], 'midday').has('504')).toBe(false);
  });
  it('stop_now never reads the rows’ raw stop values (guard)', () => {
    const src = readFileSync(new URL('./liveNowTools.ts', import.meta.url), 'utf8');
    expect(src).toContain('data.stopCardGaps(');
    expect(src).not.toMatch(/stopPeriodHeadways/);
    expect(src).not.toMatch(/scheduledGapMin: st\.scheduledGapMin/);
  });
});
