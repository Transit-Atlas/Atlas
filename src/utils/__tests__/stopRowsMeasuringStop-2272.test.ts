/**
 * #2272 (CIV-4430): a stop card row's time words and trip counts are read at its stretch's measuring stop. At Tamarack Rd
 * Station (Metro Transit 905, the Gold Line, weekday Late) they read "every 30 min until 12:26 AM" where the last bus passes
 * at 12:40 AM. At another station's stop the row keeps only its number; at the measuring stop itself the words stay. The
 * "2 trips" count toward St Paul (one passes) waits for real per-stop times (CIV-4437).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../../../shared/stopRoutes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/metro-905-weekday-civ4430.json'), 'utf8'));
const rows = (stops: string[]) => buildStopRoutes({
  siblingIdsByAgency: { 'metro-transit': new Set(stops) },
  routesByAgency: { 'metro-transit': new Set(['905']) },
  layers: { 'metro-transit': FIXTURE },
  day: 'Weekday',
  period: 'late',
}).flatMap(r => r.branches.map(b => ({ dir: b.directionId, periodText: b.periodText, tripsText: b.tripsText })));

describe('stop card words at a stop other than the measuring stop (#2272)', () => {
  it('Tamarack Rd keeps the number but not the measuring stop\'s "until" time', () => {
    const at = rows(['57437', '57438']);
    expect(at.length).toBeGreaterThan(0);
    for (const b of at) {
      expect(b.periodText ?? '').not.toMatch(/until|from/);
    }
  });

  it('the measuring stop itself keeps its words', () => {
    const woodbury = rows(['57426']).filter(b => b.dir === 0);
    expect(woodbury.length).toBe(1);
    expect(woodbury[0].periodText).toMatch(/until 12:\d\d AM/);
  });
});
