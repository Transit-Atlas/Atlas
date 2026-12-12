// CIV-5184: a full History rebuild keeps CIV-471's no-trip periods (TTC Sep 2025 lost 67 routes' lists), last in each
// route as the CIV-1850 pass wrote them, and leaves routes with none flagged as they were.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withNoTripPeriods } from '../historyV2NoTrip';

describe('withNoTripPeriods (CIV-5184)', () => {
  it('adds each flagged route its list, last, and leaves the rest untouched', () => {
    const routes = { 28: { name: 'DAVISVILLE', rep: { h: 20 } }, 34: { name: 'EGLINTON', rep: { h: 18 } } };
    const out = withNoTripPeriods(routes, { 28: ['overnight'], 34: [], 99: ['late'] });
    expect(JSON.stringify(out)).toBe('{"28":{"name":"DAVISVILLE","rep":{"h":20},"noTripPeriods":["overnight"]},"34":{"name":"EGLINTON","rep":{"h":18}}}');
    expect(out[34]).toBe(routes[34]);
  });
  it('the full rebuild writes its routes through it', () => {
    const src = readFileSync(resolve(__dirname, '..', 'backfill-history-v2.ts'), 'utf8');
    expect(src).toMatch(/routes: withNoTripPeriods\(built\.routes, noTripFlags\)/);
  });
});
