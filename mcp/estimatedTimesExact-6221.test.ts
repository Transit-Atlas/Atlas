/**
 * CIV-6221 (the exact flag): stop_frequency and route_frequency add the stop card's explanation only when a clock time the answer
 * gives is one Atlas worked out, as the rows' own `est` names it (PeriodEdge.est). A row whose times are timed answers plainly,
 * even at a stop where other rows' are estimated; where a file names none, every time at an all-estimated stop still counts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { AgencyStopEdges } from '../shared/stopEdges';
import { ESTIMATED_TIME_HINT } from '../shared/noticeCopy';
import { estimatedLinesShown } from './toolHelpers';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, any> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [{ geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '2013', stopName: 'Dufferin St at Wilson Ave', routeIds: ['29'] } }];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

/** The first row ends at 2 PM at the stop (the middle of its stretch) in midday; `est` says which of its times were worked out. */
async function setup(est?: number[], estimated?: AgencyStopEdges['estimated']) {
  const data = await import('./atlasData');
  const feats = JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) as Array<{ properties: Record<string, any> }>;
  const row = feats.filter(f => f.properties.routeId)[0].properties;
  row.rowMeasuringStopEdge = { midday: { until: 14 * 60, every: 16, ...(est ? { est } : {}) } };
  (row.stretchMeta ??= { main: {}, tails: [] }).main.refStop = '2013';
  const base = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: feats as unknown as Parameters<typeof memoryStore>[0]['files'][string] } });
  data.useStore({ ...base, async stopEdges() { return { version: 1, edges: {}, ...(estimated ? { estimated } : {}) }; } });
  return (await import('./tools')).handlers;
}
const stop = async (handlers: Awaited<ReturnType<typeof setup>>) => await handlers.stop_frequency({ agency: 'FX', stop_id: '2013' }) as Record<string, any>;
const midday = (r: Record<string, any>) => r.routes[0].destinations[0].periods['Midday (9 AM–3 PM)'] as string;

describe('stop_frequency names the explanation by the time given (CIV-6221)', () => {
  it('adds it when the row\'s end time is one Atlas worked out', async () => {
    const r = await stop(await setup([14 * 60]));
    expect(midday(r)).toBe('Every 16 min from 9 AM to 2 PM');
    expect(r.estimatedTimesNote).toBe(ESTIMATED_TIME_HINT);
  });
  it('adds nothing when that time was timed, or a different one was estimated', async () => {
    expect(await stop(await setup())).not.toHaveProperty('estimatedTimesNote');
    expect(await stop(await setup([14 * 60 + 5]))).not.toHaveProperty('estimatedTimesNote');
  });
  it('a stop where every time was worked out counts for a row that names none, when a clock time is given', async () => {
    expect((await stop(await setup(undefined, { '2013': [8, 8] }))).estimatedTimesNote).toBe(ESTIMATED_TIME_HINT);
  });
  it('a stop where only some were adds nothing for a row that names none', async () => {
    expect(await stop(await setup(undefined, { '2013': [3, 8] }))).not.toHaveProperty('estimatedTimesNote');
  });
});

describe('route_frequency (CIV-6221)', () => {
  const linesOf = (estimated?: readonly number[]) => [{ period: 'midday' as const, cardLines: [{ lines: [{ value: 'every 16 min until 2 PM', ...(estimated ? { estimated } : {}) }] }] }];
  const est = (spans: readonly number[] = [], all = false) => ({ all, spans });
  it('shows the note only where a time in a card line, or a last at the line stop, is one named as worked out', () => {
    expect(estimatedLinesShown(est(), linesOf([14 * 60]), [])).toBe(true);
    expect(estimatedLinesShown(est(), linesOf([14 * 60 + 5]), [])).toBe(false);
    expect(estimatedLinesShown(est(), linesOf([]), [])).toBe(false);
    expect(estimatedLinesShown(est(), linesOf(), [])).toBe(false);
    expect(estimatedLinesShown(est([14 * 60]), [], [{ lastAtLineStop: { time: '2 PM' } }])).toBe(true);
    expect(estimatedLinesShown(est([14 * 60]), [], [{ lastAtLineStop: { time: '3 PM' } }])).toBe(false);
    expect(estimatedLinesShown(est([], true), linesOf(), [])).toBe(true);
    expect(estimatedLinesShown(est([], true), [{ period: 'midday', cardLines: [{ lines: [{ value: 'every 16 min' }] }] }], [])).toBe(false);
  });
  it('the tool adds the explanation when a row\'s span at its measuring stop names a time as worked out, and not otherwise', async () => {
    for (const [est, expected] of [[[14 * 60], true], [undefined, false]] as const) {
      const handlers = await setup(est ? [...est] : undefined);
      const r = await handlers.route_frequency({ agency: 'FX', route: '29', day: 'Weekday' }) as Record<string, any>;
      expect('estimatedTimesNote' in r).toBe(expected);
    }
  });
});
