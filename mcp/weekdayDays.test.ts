/**
 * #710: a part-week route's summary names its weekdays, so MCP answers can say them; a route
 * whose rows carry no weekdayDays (older data, or Saturday/Sunday) names none.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { type RouteRows, summarize } from './atlasData/routes';
import { weekdayDaysField } from './atlasData/weekdayDays';
import { TOOLS } from './toolDefs';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-52-saturday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);

const routeRows = (withDays: boolean): RouteRows => ({
  key: '52',
  name: String(rows[0].routeShortName ?? '52'),
  shortName: String(rows[0].routeShortName ?? ''),
  longName: rows[0].routeLongName ?? null,
  mode: 'bus',
  rows: withDays ? rows.map(r => ({ ...r, weekdayDays: ['Thursday', 'Friday'] })) : rows,
});

describe('MCP route summaries name part-week weekdays (#710)', () => {
  it('carries the weekdays from the route rows', () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(summarize(routeRows(true), 'ttc').weekdayDays).toEqual(['Thursday', 'Friday']);
  });

  it('names none where the rows publish no weekdays', () => {
    expect(summarize(routeRows(false), 'ttc').weekdayDays).toBeUndefined();
  });
});

describe('a route whose weekdays Atlas has no list of never reads as Monday to Friday (CIV-6184)', () => {
  // The rows' own fields in release-my1wkmxm, December 24, 2026.
  const periods = (...on: string[]) => Object.fromEntries(['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'].map(k => [k, on.includes(k)]));
  const row = (fields: Record<string, unknown>) => ({ ...rows[0], weekdayDays: undefined, ...fields }) as unknown as ShapeProperties;
  const conneautLake = row({ partialWeekdayServiceByPeriod: periods('amPeak', 'midday') });
  const tahoe51 = row({ partialWeekdayServiceByPeriod: periods('evening', 'late') });

  it('says so for Crawford Conneaut Lake (Monday, Wednesday, Friday) and Tahoe 51 (Thursday, Friday)', () => {
    for (const r of [conneautLake, tahoe51]) expect(weekdayDaysField([r, r])).toEqual({ weekdayDaysNote: MCP_ANSWER_NOTES.weekdaysNotListed });
  });

  it('gives the list and no note once the route has one', () => {
    const listed = { ...tahoe51, weekdayDays: ['Thursday', 'Friday'] } as unknown as ShapeProperties;
    expect(weekdayDaysField([listed, listed])).toEqual({ weekdayDays: ['Thursday', 'Friday'] });
  });

  it('adds no note where a line runs on three weekdays or more, or there are no rows', () => {
    expect(weekdayDaysField([conneautLake, row({})])).toEqual({});
    expect(weekdayDaysField([row({})])).toEqual({});
    expect(weekdayDaysField([])).toEqual({});
  });

  it('tells the app what no list means, for a route whose rows give no sign of it (Cascades East 21, Tuesday to Friday)', () => {
    expect(TOOLS.find(t => t.name === 'route_frequency')!.description).toContain("With no list and no note, don't name the weekdays it runs");
  });
});
