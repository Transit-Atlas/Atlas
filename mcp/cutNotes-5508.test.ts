/**
 * CIV-5508 (Atlas-Internal#1710): every capped or filtered MCP answer names what it left out, through the one helper
 * MCP_ANSWER_NOTES.shownOf; a text guard keeps the "N of M shown" wording in that one place.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { stopsCut } from './tripData';
import { noArrivalsIn } from './transferTools';
import { withThinStops } from './liveTools';
import { findRouteList } from './findRouteList';
import { BUNCHING_WORST_STOPS_SHOWN, FIND_ROUTE_FAMILY_MAX, SPEED_LIST_MAX, TRANSFER_STOP_NAMES_SHOWN, TRIP_STOPS_SHOWN } from '../shared/rules/limits';
import { periodWithHours, PERIOD_KEYS } from '../shared/config';

const names = (n: number) => Array.from({ length: n }, (_, i) => `Stop ${i}`);

describe('the shared helper', () => {
  it('says N of M shown and how to get the rest', () => {
    expect(MCP_ANSWER_NOTES.shownOf(8, 12, 'ask again')).toBe('8 of 12 shown; ask again');
  });
  it('says when a limit was clamped, with the most', () => {
    expect(MCP_ANSWER_NOTES.limitClamped(200, SPEED_LIST_MAX)).toContain(String(SPEED_LIST_MAX));
  });
});

describe('cut lists name what they left out', () => {
  it('combined_frequency and trip_time: stops past the cap are counted, none when under it', () => {
    const cut = stopsCut({ fromAll: names(TRIP_STOPS_SHOWN + 3), toAll: names(2) });
    expect(cut.fromMore).toMatch(new RegExp(`^${TRIP_STOPS_SHOWN} of ${TRIP_STOPS_SHOWN + 3} shown; `));
    expect(cut.toMore).toBeUndefined();
    expect(stopsCut({ fromAll: names(TRIP_STOPS_SHOWN), toAll: [] })).toEqual({});
  });
  it('route_bunching: worst stops count the stops measured; unchanged where not cut or not counted', () => {
    const worst = names(BUNCHING_WORST_STOPS_SHOWN).map(name => ({ name, departures: 50 }));
    const cut = withThinStops([{ worstStops: worst, stopsMeasured: 20 }]).byDirection[0];
    expect(cut.worstStopsMore).toMatch(new RegExp(`^${BUNCHING_WORST_STOPS_SHOWN} of 20 shown; `));
    expect('stopsMeasured' in cut).toBe(false);
    expect(withThinStops([{ worstStops: worst, stopsMeasured: BUNCHING_WORST_STOPS_SHOWN }]).byDirection[0].worstStopsMore).toBeUndefined();
    expect(withThinStops([{ worstStops: worst }]).byDirection[0].worstStopsMore).toBeUndefined();
  });
  it('find_route: a family past the cap is counted', () => {
    const all = Array.from({ length: FIND_ROUTE_FAMILY_MAX + 4 }, (_, i) => ({ shortName: `Zum ${i}`, name: `Zum ${i}`, longName: null, mode: 'bus', routeIds: [`z${i}`] })) as never[];
    const out = findRouteList({ slug: 'x', name: 'X' }, all, 'Zum');
    expect(out.routes.length).toBe(FIND_ROUTE_FAMILY_MAX);
    expect(out.routesMore).toMatch(new RegExp(`^${FIND_ROUTE_FAMILY_MAX} of ${FIND_ROUTE_FAMILY_MAX + 4} shown; `));
  });
  it('transfer_waits: parts of the day with no arrival are named, or "none"', () => {
    const all = PERIOD_KEYS.map(k => ({ period: periodWithHours(k) }));
    expect(noArrivalsIn(all)).toBe('none');
    expect(noArrivalsIn(all.slice(1))).toEqual([periodWithHours(PERIOD_KEYS[0])]);
  });
  it('the other notes read their caps from the one constants', () => {
    expect(TRANSFER_STOP_NAMES_SHOWN).toBe(4);
    expect(MCP_ANSWER_NOTES.speedCoverage(33, 192, 'Because.')).toMatch(/^33 of 192 routes Live analysed have Speed figures; the other 159 /);
    expect(MCP_ANSWER_NOTES.sidesWithoutArrivals(2, 5)).toContain('2 of the 5 stops');
    expect(MCP_ANSWER_NOTES.routesWithoutTrips(3)).toContain('3 of the routes');
    expect(MCP_ANSWER_NOTES.transferLeftOut('A', 'B')).toContain('noArrivalsIn');
  });
});

describe('the "N of M shown" wording is built in one place', () => {
  const root = join(__dirname, '..');
  const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    if (n === 'node_modules' || n.startsWith('.')) return [];
    return statSync(p).isDirectory() ? files(p) : /\.ts$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
  it('only mcp/answerNotes.ts builds it', () => {
    const builders = [...files(join(root, 'mcp')), ...files(join(root, 'shared'))]
      .filter(p => /\$\{[^}]+\} of \$\{[^}]+\} shown/.test(readFileSync(p, 'utf8')))
      .map(p => p.slice(root.length + 1));
    expect(builders).toEqual(['mcp/answerNotes.ts']);
  });
});
