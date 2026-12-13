/**
 * #2138 (CIV-4389): stop_frequency listed Overnight in allRoutes but never in a route's destinations (SFMTA 38 at Geary
 * Blvd & St Joseph's Ave: AM peak through Late only, while allRoutes gave Overnight 8 trips). An Overnight row with no
 * night figure dropped its words. It now reads its trips, as route_frequency gives Overnight; a row with no trips at the
 * stop then still says nothing rather than "Irregular".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stopRowText } from './atlasData/stopsNear';
import { noNumberRowLabel } from '../shared/noticeCopy';

const NONE = noNumberRowLabel({ nightView: false });

describe('stop_frequency Overnight rows (#2138)', () => {
  it('reads an Overnight row with no night figure by its trips', () => {
    expect(stopRowText({ overnightCard: true, tripsText: '8 trips from 2–6 AM' }, null, null)).toBe('8 trips from 2–6 AM');
  });

  it('leaves out an Overnight row with no trips at the stop, never "Irregular"', () => {
    expect(stopRowText({ overnightCard: true, tripsText: NONE }, null, null)).toBeNull();
    expect(stopRowText({ overnightCard: true }, null, null)).toBeNull();
  });

  it('keeps the night figure and every other period as before', () => {
    expect(stopRowText({ overnightCard: true, tripsText: '8 trips from 2–6 AM' }, 30, null)).toMatch(/30/);
    expect(stopRowText({ tripsText: '2 trips from 9–11 AM' }, null, null)).toBe('2 trips from 9–11 AM');
    expect(stopRowText({}, null, null)).toBe(NONE);
    expect(stopRowText({ periodText: 'until 9 PM' }, 10, null)).toBe('until 9 PM');
  });

  // Guard: stop_frequency reads every period from the shared list (Overnight included), and no Overnight shortcut drops it.
  it('reads every period from shared PERIOD_KEYS, with no Overnight shortcut', () => {
    const src = readFileSync(join(import.meta.dirname, 'atlasData/stopsNear.ts'), 'utf8');
    expect(src).toMatch(/for \(const period of PERIOD_KEYS\)/);
    expect(src).toMatch(/from '\.\.\/\.\.\/shared\/config'/);
    expect(src).not.toMatch(/overnightCard \? null/);
    expect(src).not.toMatch(/['"]overnight['"]\s*,\s*['"]|\[\s*['"]am['"]/);
  });
});
