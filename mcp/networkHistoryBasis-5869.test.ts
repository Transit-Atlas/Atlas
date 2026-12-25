/**
 * CIV-5869: network_history's 2026 headline for TTC at AM peak ≤15 min (84 of 172, slowest-wait basis, History's
 * routes only) read as the same measure as routes_at_frequency's today count (100 of 187, typical-wait basis):
 * the gap had to be explained from a figureNote for one and a note buried after the years for the other. Each
 * answer now names its wait basis, and History its coverage limit, in figureNote before its headline counts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { FIGURE_LABELS, gradeFigure } from './toolHelpers';
import { PERIOD_KEYS } from '../shared/config';
import type { HistoryNetwork } from '../shared/historyNetwork';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: 's1', stopName: 'Dufferin Station', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.401, 43.701] }, properties: { stopId: 's2', stopName: 'Dufferin St at Bloor St', routeIds: ['29'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
// AM peak is the first cell: route 29 meets ≤15 on the slowest-wait basis, 929 runs but does not, and History
// holds no 2026 schedule for route 60 at all (its count is History's, never the agency's total).
const cells = (amPeak: number | 'none') => PERIOD_KEYS.map((_, i) => i === 0 ? amPeak : null);
const historyNetwork: HistoryNetwork = {
  v: 1, years: [2025, 2026], routes: [['29', null], ['929', null], ['60', null]],
  byYear: {
    '2025': [[0, null, { Weekday: cells(10) }], [1, null, { Weekday: cells(20) }], [2, null, { Weekday: cells(10) }]],
    '2026': [[0, null, { Weekday: cells(10) }], [1, null, { Weekday: cells(20) }]],
  },
};

type HistOut = { figureNote: string; years: Array<{ year: number; routesMeeting: number; routesWithFrequency: number }>; note: string };
type TodayOut = { figureNote: string; meeting: unknown[]; routesRunningInPeriod: number };

describe('each headline names its wait basis (CIV-5869)', () => {
  data.useStore({
    ...memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }),
    historyNetwork: async () => historyNetwork,
    historyIndex: async () => [['29', null], ['929', null], ['60', null]],
  });

  it('network_history: figureNote before the years ties routesMeeting/routesWithFrequency to the slowest-wait grade and History coverage', async () => {
    const out = await handlers.network_history({ agency: 'FX', period: 'AM peak', every: 15, day: 'Weekday' }) as HistOut;
    expect(out.figureNote).toBe(MCP_ANSWER_NOTES.networkHistoryFigure(gradeFigure("Each route's figure is", 'routes_at_frequency')));
    expect(out.figureNote).toMatch(/slowest regular wait.*not the typical wait routes_at_frequency gives/);
    expect(out.figureNote).toMatch(/routes meeting the bar and routes with a frequency are counted on that slowest-wait basis, from the routes History holds that year only/);
    expect(out.figureNote).toMatch(/never as today's totals or as the same measure as routes_at_frequency's typical-wait count/);
    expect(Object.keys(out).indexOf('figureNote')).toBeLessThan(Object.keys(out).indexOf('years'));
    // The counts themselves are unchanged: computed, not reworded into a different figure.
    expect(out.years).toMatchObject([{ year: 2025, routesMeeting: 2, routesWithFrequency: 3 }, { year: 2026, routesMeeting: 1, routesWithFrequency: 2 }]);
  });

  it('routes_at_frequency: figureNote names the typical-wait basis of the meeting count, mirroring network_history', async () => {
    const out = await handlers.routes_at_frequency({ agency: 'FX', period: 'midday', every: 60, day: 'Weekday' }) as TodayOut;
    expect(out.figureNote).toBe(MCP_ANSWER_NOTES.routesAtFrequencyFigure(FIGURE_LABELS.typical));
    expect(out.figureNote).toMatch(/The wait on it is the typical wait, and meeting is counted on that typical-wait basis/);
    expect(out.figureNote).toMatch(/never as the same measure as network_history's slowest-wait counts/);
    expect(Object.keys(out).indexOf('figureNote')).toBeLessThan(Object.keys(out).indexOf('meeting'));
    expect(out.meeting.length).toBeGreaterThan(0);
    expect(out.routesRunningInPeriod).toBeGreaterThan(0);
  });
});
