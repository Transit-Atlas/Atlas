import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NEARBY_METERS, NEARBY_ROUTES_MAX, NEARBY_ROUTES_METERS } from '../../../shared/connections';
import { applyNearbyRoutesRule, runsInPeriod, type NearbyRuleEntry } from '../nearbyRoutesRule';

// CIV-3338 guard (Ryan 2026-11-30, picked "1"): nothing beyond the stop card's nearby distance (200 m), nothing not running in the
// picked period, most frequent first.
const entry = (routeShortName: string, headway: number | null, distanceMeters: number, extra: Partial<NearbyRuleEntry> = {}): NearbyRuleEntry =>
  ({ routeShortName, routeLongName: '', headway, distanceMeters, ...extra });

const entries: NearbyRuleEntry[] = [
  entry('75', 6, NEARBY_ROUTES_METERS + 1),
  entry('6', 12, NEARBY_ROUTES_METERS),
  entry('97', null, 100),
  entry('19', null, 150, { limited: true }),
  entry('503', 8, 50),
  entry('121', 20, 300),
  entry('509', 4, 150),
  entry('202', null, 200, { noRegular: true }),
];

describe('Nearby routes rule (CIV-3338)', () => {
  const result = applyNearbyRoutesRule(entries);

  it('lists nothing beyond 200 m, and every route within it', () => {
    // "from Union Station I wouldn't say the 504 or 501 are nearby": 200 m for this list; the connections tools keep 400.
    expect(NEARBY_ROUTES_METERS).toBe(200);
    expect(NEARBY_METERS).toBe(400);
    expect(result.every(r => r.distanceMeters <= NEARBY_ROUTES_METERS)).toBe(true);
    expect(result.map(r => r.routeShortName)).not.toContain('75');
    expect(result.map(r => r.routeShortName)).not.toContain('121');
    // A stop exactly at the distance counts, as everywhere else that reads it.
    expect(result.map(r => r.routeShortName)).toContain('6');
  });

  it('lists nothing that does not run in the picked period', () => {
    expect(result.every(runsInPeriod)).toBe(true);
    expect(result.map(r => r.routeShortName)).not.toContain('97');
  });

  it('puts the most frequent first', () => {
    const numbers = result.map(r => r.headway).filter((h): h is number => h != null);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    expect(result.map(r => r.routeShortName)).toEqual(['509', '503', '6', '19', '202']);
    // Routes with no number (limited, irregular) come after every route with one.
    const firstWordsOnly = result.findIndex(r => r.headway == null);
    expect(result.slice(firstWordsOnly).every(r => r.headway == null)).toBe(true);
  });

  it('ranks a range by its faster end when the grades tie, never above a faster grade', () => {
    // CIV-3338: TTC 504 "every 5–10 min" read wrong below 114 "every 10 min"; 503 "every 8" keeps its faster grade.
    const ranked = applyNearbyRoutesRule([
      entry('114', 10, 25),
      entry('504', 10, 150, { sharedHeadway: 5 }),
      entry('503', 8, 150),
      entry('121', 20, 25),
    ]).map(r => r.routeShortName);
    expect(ranked).toEqual(['503', '504', '114', '121']);
  });

  it('shows at most 5, the most frequent ones (Ryan 2026-12-01: "5 I think")', () => {
    expect(NEARBY_ROUTES_MAX).toBe(5);
    const many = Array.from({ length: NEARBY_ROUTES_MAX + 4 }, (_, i) => entry(String(100 + i), 30 - i, 50));
    const shown = applyNearbyRoutesRule(many);
    expect(shown).toHaveLength(NEARBY_ROUTES_MAX);
    // The kept ones are the most frequent: every dropped route runs less often than every kept one.
    const slowestKept = Math.max(...shown.map(r => r.headway as number));
    const dropped = many.filter(e => !shown.includes(e));
    expect(dropped.every(e => (e.headway as number) >= slowestKept)).toBe(true);
    // The limit is the shared constant, never a typed copy in the rule or the card.
    const rule = readFileSync(resolve(__dirname, '../nearbyRoutesRule.ts'), 'utf8');
    expect(rule).toContain('.slice(0, NEARBY_ROUTES_MAX)');
    expect(rule).not.toMatch(/slice\(0,\s*\d/);
  });

  it('reads the shared distance, never a typed number', () => {
    const sidebar = readFileSync(resolve(__dirname, '../../components/Interval/sidebar/useStopCardData.ts'), 'utf8');
    const block = sidebar.slice(sidebar.indexOf('const nearbyConnections = useMemo'), sidebar.indexOf('return { currentStop'));
    expect(block).toContain('NEARBY_ROUTES_METERS');
    expect(block).toContain('applyNearbyRoutesRule');
    expect(block).not.toMatch(/\b(200|400|600|800)\b/);
  });

  it('the stop card lists every nearby route, no "Show more", and a route with no number reads Irregular', () => {
    // "And no need for a "show more" button"; "61, 68 and ONTC" have no frequency, so they read Irregular.
    const card = readFileSync(resolve(__dirname, '../../components/Interval/panels/StopCard.tsx'), 'utf8');
    expect(card).toContain('nearbyConnections.map(');
    expect(card).not.toMatch(/ShowMore|slice\(0,/);
    expect(card).toContain('limitedLabel={routeListNoNumberText({ tripsText })}');
  });
});

// CIV-3356 (Ryan 2026-12-03, picked "1"): Near you uses the same rule, from the same source, so the two can't drift.
describe('Near you reads the stop card rule (CIV-3356)', () => {
  const src = readFileSync(resolve(__dirname, '../../hooks/useNearbyRoutes.ts'), 'utf8');
  it('useNearbyRoutes returns applyNearbyRoutesRule\'s list', () => {
    expect(src).toMatch(/import \{ applyNearbyRoutesRule(?:, \w+)* \} from '\.\.\/utils\/nearbyRoutesRule'/);
    expect(src).toMatch(/return applyNearbyRoutesRule\(/);
  });
  it('and types no distance or count of its own', () => {
    const code = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code).not.toMatch(new RegExp(`\\b(${NEARBY_ROUTES_METERS}|${NEARBY_ROUTES_MAX})\\b`));
    expect(code).not.toMatch(/NEARBY_ROUTES_(METERS|MAX)/);
  });
});
